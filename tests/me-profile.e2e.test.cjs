require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('me profile: a customer edits their own name and email', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'pf' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    keys = []
  let app
  const account = async (name, kind = 'customer') => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      customer = randomUUID(),
      phone = '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : `${name}-${tag}`,
      kind === 'customer' ? phone : null,
    ])
    if (kind === 'customer')
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,$3,'app',now())`,
        [customer, p, 'Name ' + name],
      )
    else {
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [dept, tag],
      )
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [randomUUID(), p, 'E' + tag, dept],
      )
    }
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, customer, phone }
  }
  try {
    await q.connect()
    const a = await account('a'),
      b = await account('b'),
      staff = await account('s', 'staff')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/me/profile'
    const call = (method, u, body, o = {}) => {
      if (o.key) keys.push(o.key)
      return fetch(url, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.key ? { 'idempotency-key': o.key } : {}),
          ...(o.match !== undefined ? { 'if-match': o.match } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const patch = (u, body, o = {}) => call('PATCH', u, body, { key: randomUUID(), ...o })
    const refuse = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const rows = async (u) =>
      (
        await q.query(
          `select c.version cv,c.full_name,p.email,p.phone,p.version pv from customer c join principal p on p.id=c.actor where p.id=$1`,
          [u.p],
        )
      ).rows[0]

    // Customers only.
    assert.equal((await call('GET')).status, 401)
    assert.equal((await patch(null, { full_name: 'x' })).status, 401)
    assert.equal((await call('GET', staff)).status, 403)
    assert.equal((await patch(staff, { full_name: 'x' })).status, 403)

    // Reading.
    const g = await call('GET', a)
    assert.equal(g.status, 200)
    assert.equal(g.headers.get('etag'), '"1"')
    assert.equal(g.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await g.json(), { full_name: 'Name a', phone: a.phone })

    // Validation. The phone is not editable here.
    assert.equal((await call('PATCH', a, { full_name: 'x' })).status, 400, 'a key is required')
    for (const body of [
      undefined,
      null,
      [],
      {},
      { phone: '+201000000009' },
      { full_name: 'x', extra: 1 },
      { full_name: '' },
      { full_name: ' ' },
      { full_name: 5 },
      { full_name: 'x'.repeat(201) },
      { email: 'nope' },
      { email: 'a@b' },
      { email: 5 },
      { email: '' },
    ])
      assert.equal((await patch(a, body)).status, 400, JSON.stringify(body))
    assert.equal((await patch(a, { full_name: 'x' }, { match: 'abc' })).status, 400)
    assert.deepEqual(await rows(a), { cv: 1, full_name: 'Name a', email: null, phone: a.phone, pv: 1 })

    // Changing the name.
    const key = randomUUID()
    const r1 = await patch(a, { full_name: '  New Name  ' }, { key })
    assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
    const rec = await r1.json()
    assert.deepEqual([rec.id, rec.version, rec.state], [a.customer, 2, 'updated'])
    assert.equal(r1.headers.get('etag'), '"2"')
    assert.deepEqual(await rows(a), { cv: 2, full_name: 'New Name', email: null, phone: a.phone, pv: 1 })
    assert.deepEqual(await (await patch(a, { full_name: '  New Name  ' }, { key })).json(), rec)
    await refuse(await patch(a, { full_name: 'Other' }, { key }), 409, 'IDEMPOTENCY_CONFLICT')
    assert.equal((await rows(a)).full_name, 'New Name')

    // Nothing to change, and stale versions, spend no key.
    const nk = randomUUID()
    await refuse(await patch(a, { full_name: 'New Name' }, { key: nk }), 422, 'NO_CHANGE')
    await refuse(await patch(a, { full_name: 'Newer' }, { key: nk, match: '"1"' }), 412, 'STALE_VERSION')
    assert.equal((await patch(a, { full_name: 'Newer' }, { key: nk, match: '"2"' })).status, 200)
    assert.equal((await rows(a)).full_name, 'Newer')

    // Email: stored lower case on the login identity, shown back, and the phone never moves.
    const r2 = await patch(a, { email: 'Me@Example.COM' })
    assert.equal((await r2.json()).version, 4)
    assert.deepEqual(await (await call('GET', a)).json(), {
      full_name: 'Newer',
      phone: a.phone,
      email: 'me@example.com',
    })
    const s = await rows(a)
    assert.deepEqual([s.email, s.phone, s.pv], ['me@example.com', a.phone, 2])
    await refuse(await patch(a, { email: 'me@example.com' }), 422, 'NO_CHANGE')
    // Both at once.
    const r3 = await patch(a, { full_name: 'Both', email: 'both@example.com' })
    assert.equal((await r3.json()).version, 5)
    assert.deepEqual([(await rows(a)).full_name, (await rows(a)).email], ['Both', 'both@example.com'])

    // The log names fields, never values.
    const au = (
      await q.query(
        `select after_data from audit_event where action='profile_update' AND target=$1 order by occurred`,
        [a.customer],
      )
    ).rows.map((r) => r.after_data.fields)
    assert.deepEqual(au, [['full_name'], ['full_name'], ['email'], ['full_name', 'email']])
    assert.ok(
      !JSON.stringify(
        (await q.query(`select after_data from audit_event where target=$1`, [a.customer])).rows,
      ).includes('example.com'),
    )
    // Others are untouched.
    assert.deepEqual(await rows(b), { cv: 1, full_name: 'Name b', email: null, phone: b.phone, pv: 1 })
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const cust = (
      await q.query('select id from customer where actor=any($1)', [made]).catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where actor=any($1) OR target=any($2)', [made, cust])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
