require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'me deletion: a customer asks for review of closing their account',
  { timeout: 120000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'dl' + randomBytes(4).toString('hex'),
      base = randomUUID(),
      made = [],
      keys = [],
      roles = []
    let app
    const account = async (name, kind = 'customer') => {
      const p = randomUUID(),
        token = randomBytes(32).toString('base64url'),
        staff = randomUUID(),
        customer = randomUUID()
      made.push(p)
      await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
        p,
        kind,
        kind === 'customer' ? null : `${name}-${tag}`,
        kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
      ])
      if (kind === 'customer')
        await q.query(
          `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
          [customer, p],
        )
      else {
        await q.query(
          `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
          [staff, p, 'E' + name + tag, base],
        )
        const r = randomUUID()
        roles.push(r)
        await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
          r,
          `${name}-${tag}`,
        ])
        for (const op of ['get_me_deletion', 'post_me_deletion'])
          await q.query(
            `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'organization',true)`,
            [randomUUID(), r, op],
          )
        await q.query(
          `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
          [randomUUID(), staff, r],
        )
      }
      await q.query(
        `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
        [randomUUID(), p, tokenHash(token)],
      )
      return { p, token, customer }
    }
    try {
      await q.connect()
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [base, tag + 'a'],
      )
      const a = await account('a'),
        b = await account('b'),
        sa = await account('sa', 'staff')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const root = (await app.getUrl()) + '/api/v1/me/deletion'
      const call = (method, u, body, key) => {
        if (key) keys.push(key)
        return fetch(root, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(key ? { 'idempotency-key': key } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      }
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const cases = (c) =>
        q
          .query(`select * from support_case where customer=$1 AND kind='deletion'`, [c.customer])
          .then((r) => r.rows)

      // Customers only.
      assert.equal((await call('GET')).status, 401)
      assert.equal((await call('POST', null, {}, randomUUID())).status, 401)
      assert.equal((await call('GET', sa)).status, 403)
      assert.equal((await call('POST', sa, {}, randomUUID())).status, 403)

      // Nothing to show yet.
      await refuse(await call('GET', a), 404, 'NOT_FOUND')
      for (const body of [
        null,
        'x',
        [],
        { extra: 1 },
        { reason: '' },
        { reason: ' ' },
        { reason: 5 },
        { reason: 'x'.repeat(1001) },
      ])
        assert.equal((await call('POST', a, body, randomUUID())).status, 400, JSON.stringify(body))
      assert.equal((await call('POST', a, { reason: 'x' })).status, 400, 'a key is required')
      assert.equal((await cases(a)).length, 0)

      // Asking.
      const key = randomUUID()
      const r1 = await call('POST', a, { reason: 'Moving abroad, phone 0100 secret' }, key)
      assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
      assert.equal(r1.headers.get('etag'), '"1"')
      const t1 = await r1.json()
      assert.deepEqual([t1.version, t1.state], [1, 'open'])
      assert.deepEqual(
        await (await call('POST', a, { reason: 'Moving abroad, phone 0100 secret' }, key)).json(),
        t1,
        'a replay returns the first receipt',
      )
      await refuse(await call('POST', a, { reason: 'other' }, key), 409, 'IDEMPOTENCY_CONFLICT')
      assert.equal((await cases(a)).length, 1)
      // One request at a time. The refusal spends no key.
      const key2 = randomUUID()
      await refuse(await call('POST', a, {}, key2), 409, 'DELETION_PENDING')
      assert.equal((await cases(a)).length, 1)

      // What the customer sees: no reason, no notes.
      const g = await call('GET', a)
      assert.equal(g.status, 200)
      assert.equal(g.headers.get('cache-control'), 'no-store')
      const cur = await g.json()
      assert.deepEqual(Object.keys(cur).sort(), ['id', 'opened', 'ref', 'state'])
      assert.deepEqual([cur.id, cur.state], [t1.id, 'open'])
      assert.match(cur.ref, /^SC-[0-9A-F]{12}$/)
      assert.ok(!JSON.stringify(cur).includes('secret'))
      const row = (await cases(a))[0]
      assert.deepEqual([row.kind, row.state, row.priority, row.owner], ['deletion', 'open', false, null])
      assert.equal(row.summary, 'Moving abroad, phone 0100 secret')
      const au = (
        await q.query(
          `select after_data from audit_event where action='deletion_request' AND target=$1`,
          [t1.id],
        )
      ).rows
      assert.equal(au.length, 1)
      assert.deepEqual(au[0].after_data, { reason_given: true })
      // Asking does not close anything by itself.
      assert.equal(
        (await q.query('select state from principal where id=$1', [a.p])).rows[0].state,
        'active',
      )
      // Another customer sees nothing of it.
      await refuse(await call('GET', b), 404, 'NOT_FOUND')

      // The review's progress shows. Once closed, the request is no longer current and a new one is allowed.
      for (const s of ['review', 'resolved']) {
        await q.query(`update support_case set state=$2 where id=$1`, [t1.id, s])
        assert.equal((await (await call('GET', a)).json()).state, s)
        await refuse(await call('POST', a, {}, randomUUID()), 409, 'DELETION_PENDING')
      }
      await q.query(`update support_case set state='closed' where id=$1`, [t1.id])
      await refuse(await call('GET', a), 404, 'NOT_FOUND')
      const t2 = await (await call('POST', a, undefined, randomUUID())).json()
      assert.notEqual(t2.id, t1.id)
      assert.equal((await cases(a)).length, 2)
      assert.equal(
        (await cases(a)).find((c) => c.id === t2.id).summary,
        'Customer asked to delete their account',
      )
      assert.equal((await (await call('GET', a)).json()).id, t2.id)
      // Concurrent asks leave one open case.
      await q.query(`update support_case set state='closed' where id=$1`, [t2.id])
      const many = await Promise.all([1, 2, 3, 4].map(() => call('POST', a, {}, randomUUID())))
      assert.equal(many.filter((r) => r.status === 200).length, 1)
      assert.equal((await cases(a)).filter((c) => c.state !== 'closed').length, 1)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const cust = (
        await q.query('select id from customer where actor=any($1)', [made]).catch(() => ({ rows: [] }))
      ).rows.map((r) => r.id)
      const sc = (
        await q
          .query('select id from support_case where customer=any($1)', [cust])
          .catch(() => ({ rows: [] }))
      ).rows.map((r) => r.id)
      await run('delete from audit_event where actor=any($1) OR target=any($2)', [made, sc])
      await run('delete from support_case where id=any($1)', [sc])
      await run('delete from dedup where key=any($1)', [keys])
      await run('delete from staff_role where role=any($1)', [roles])
      await run('delete from grant_rule where role=any($1)', [roles])
      await run('delete from session_record where actor=any($1)', [made])
      await run('delete from customer where actor=any($1)', [made])
      await run('delete from staff where actor=any($1)', [made])
      await run('delete from principal where id=any($1)', [made])
      await run('delete from role where id=any($1)', [roles])
      await run('delete from department where id=$1', [base])
      await q.end().catch(() => {})
    }
  },
)
