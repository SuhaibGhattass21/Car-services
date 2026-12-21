require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')
const { redact } = require('../dist/modules/evidence/domain/rules/audit-event.rules')

const SECRET = 'leak-' + require('node:crypto').randomBytes(6).toString('hex')
test('audit events: Super Admin reads history with secrets hidden', { timeout: 90000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'au' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    made = [],
    roles = [],
    targets = []
  let app
  const role = async (name, scope) => {
    const id = randomUUID()
    roles.push(id)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
      id,
      `${name}-${tag}`,
    ])
    for (const op of ['get_audit_events', 'get_audit_events_id'])
      await q.query(`insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`, [
        randomUUID(),
        id,
        op,
        scope,
      ])
    return id
  }
  const account = async (name, o = {}) => {
    const { kind = 'staff', r = null } = o
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : `${name}-${tag}`,
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
    ])
    if (kind !== 'customer')
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, base],
      )
    if (r)
      await q.query(
        `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
        [randomUUID(), staff, r],
      )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, staff }
  }
  try {
    // The redaction rule on its own.
    assert.deepEqual(
      redact({
        name: 'x',
        password: 'p',
        nested: { apiToken: 't', otp_code: '1', list: [{ phone: '+2', ok: 1 }] },
        pin_at: 'x',
        code: 'keep',
        contact: 'a@b',
      }),
      {
        name: 'x',
        password: '[redacted]',
        nested: {
          apiToken: '[redacted]',
          otp_code: '[redacted]',
          list: [{ phone: '[redacted]', ok: 1 }],
        },
        pin_at: '[redacted]',
        code: 'keep',
        contact: '[redacted]',
      },
    )
    assert.equal(redact('plain'), 'plain')
    assert.equal(redact(null), null)

    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      base,
      tag + 'a',
    ])
    const sa = await account('sa', { r: await role('sa', 'organization') }),
      mgr = await account('mgr', { r: await role('mgr', 'department') }),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' }),
      subject = await account('subject')
    const add = async (o) => {
      const id = randomUUID(),
        target = o.target ?? randomUUID()
      targets.push(target)
      await q.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred) values($1,$2,$3,'thing',$4,$5,$6,$7,$8,now())`,
        [
          id,
          o.actor === undefined ? subject.p : o.actor,
          o.action ?? 'thing_change',
          target,
          o.before ?? null,
          o.after ?? null,
          o.reason ?? null,
          randomUUID(),
        ],
      )
      return id
    }
    const e1 = await add({
      before: { label: 'a', contact: 'x@y.test' },
      after: { label: 'b', contact: 'z@y.test', nested: { token: SECRET, n: 1 } },
      reason: 'because',
    })
    const e2 = await add({ actor: null, action: 'system_job' })
    const e3 = await add({ actor: sa.p, after: { password_hash: 'h', ok: true } })
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const get = (path, u) =>
      fetch(root + '/audit-events' + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })

    // Access: organization grant only.
    assert.equal((await get('')).status, 401)
    for (const u of [nobody, cust, mgr]) {
      assert.equal((await get('', u)).status, 403)
      assert.equal((await get('/' + e1, u)).status, 403)
    }
    // Validation.
    for (const bad of [
      '?actor=x',
      '?limit=0',
      '?limit=101',
      '?cursor=zz',
      '?action=a',
      '?updated_after=today',
    ])
      assert.equal((await get(bad, sa)).status, 400, bad)
    assert.equal((await get('/nope', sa)).status, 400)
    assert.equal((await get('/' + randomUUID(), sa)).status, 404)

    // Read.
    const r = await get('/' + e1, sa)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('cache-control'), 'no-store')
    assert.ok(r.headers.get('etag'))
    const ev = await r.json()
    assert.deepEqual(
      [ev.actor, ev.action, ev.target_type, ev.reason],
      [subject.p, 'thing_change', 'thing', 'because'],
    )
    assert.deepEqual(ev.before_data, { label: 'a', contact: '[redacted]' })
    assert.deepEqual(ev.after_data, {
      label: 'b',
      contact: '[redacted]',
      nested: { token: '[redacted]', n: 1 },
    })
    assert.ok(!JSON.stringify(ev).includes('x@y.test') && !JSON.stringify(ev).includes(SECRET))
    // Redaction is for display only: the stored row is unchanged.
    assert.equal(
      (await q.query('select after_data from audit_event where id=$1', [e1])).rows[0].after_data.nested
        .token,
      SECRET,
    )
    const sys = await (await get('/' + e2, sa)).json()
    assert.equal(
      'actor' in sys || 'before_data' in sys || 'reason' in sys,
      false,
      'empty fields are left out',
    )
    assert.deepEqual((await (await get('/' + e3, sa)).json()).after_data, {
      password_hash: '[redacted]',
      ok: true,
    })

    // List, filter, page.
    // Follows every page, so other tests writing audit rows at the same time cannot hide ours.
    const list = async (qs) => {
      const out = []
      let cursor
      for (let n = 0; n < 200; n++) {
        const r = await get(
          '?limit=100' + qs + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
          sa,
        )
        assert.equal(r.status, 200)
        const b = await r.json()
        out.push(...b.items)
        cursor = b.next_cursor
        if (!cursor) break
      }
      return out
    }
    assert.deepEqual(
      (await list('&actor=' + subject.p)).map((x) => x.id),
      [e1],
    )
    assert.deepEqual(
      (await list('&actor=' + sa.p)).map((x) => x.id).filter((x) => x === e3),
      [e3],
    )
    const all = await list('')
    assert.ok([e1, e2, e3].every((id) => all.some((x) => x.id === id)))
    assert.ok(
      all.every((x) => !JSON.stringify(x).includes(SECRET)),
      'no list row leaks',
    )
    assert.deepEqual(await list('&updated_after=' + new Date(Date.now() + 60000).toISOString()), [])
    const page = await (await get('?limit=1', sa)).json()
    assert.ok(page.next_cursor)
    assert.equal(
      (await get('?limit=1&actor=' + subject.p + '&cursor=' + encodeURIComponent(page.next_cursor), sa))
        .status,
      400,
    )
    assert.equal((await get('?limit=1&cursor=' + encodeURIComponent(page.next_cursor), sa)).status, 200)
    // The history is read-only.
    for (const m of ['POST', 'PATCH', 'DELETE'])
      assert.equal(
        (
          await fetch(root + '/audit-events/' + e1, {
            method: m,
            headers: { authorization: 'Bearer ' + sa.token, 'content-type': 'application/json' },
            body: m === 'DELETE' ? undefined : '{}',
          })
        ).status,
        404,
      )
    // Grants are live.
    await q.query(
      `update grant_rule set active=false where operation='get_audit_events' AND role=any($1)`,
      [roles],
    )
    assert.equal((await get('', sa)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where target=any($1) OR actor=any($2)', [targets, made])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [base])
    await q.end().catch(() => {})
  }
})
