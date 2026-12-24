require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')
const { openToken } = require('../dist/modules/evidence/domain/rules/device.rules')

test('devices: revocable push destinations tied to a session', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'dv' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    keys = []
  let app
  const session = async (p) => {
    const token = randomBytes(32).toString('base64url'),
      id = randomUUID()
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [id, p, tokenHash(token)],
    )
    return { token, id }
  }
  const account = async (kind) => {
    const p = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : 'st-' + p.slice(0, 8),
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
    ])
    if (kind === 'customer')
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
        [randomUUID(), p],
      )
    if (kind === 'staff')
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [randomUUID(), p, 'E' + p.slice(0, 8), dept],
      )
    return { p, ...(await session(p)) }
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      dept,
      tag,
    ])
    const cust = await account('customer'),
      other = await account('customer'),
      staff = await account('staff')
    const cust2 = { ...cust, ...(await session(cust.p)) } // a second session of the same customer
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const call = (path, u, o = {}) => {
      const key = o.key ?? (o.method === 'POST' ? randomUUID() : null)
      if (key) keys.push(key)
      return fetch(root + '/devices' + path, {
        method: o.method ?? 'GET',
        headers: {
          ...(o.body ? { 'content-type': 'application/json' } : {}),
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(key && o.key !== '' ? { 'idempotency-key': key } : {}),
        },
        body: o.body ? JSON.stringify(o.body) : undefined,
      })
    }
    const register = (body, u = cust, key) => call('/register', u, { method: 'POST', body, key })
    const unregister = (id, u = cust, key) => call('/' + id + '/unregister', u, { method: 'POST', key })
    const tok = (n) => 'fcm-' + tag + '-' + n + '-xxxxxxxxxxxxxxxx'
    const rows = async (p) =>
      (await q.query('select * from push_device where actor=$1 order by created_at', [p])).rows
    const ids = async (u) => (await (await call('', u)).json()).items.map((x) => x.id)

    // Input and access
    assert.equal((await register({ platform: 'ios', push_token: tok(1) }, null)).status, 401)
    for (const bad of [
      {},
      { platform: 'ios' },
      { push_token: tok(1) },
      { platform: 'web', push_token: tok(1) },
      { platform: 'ios', push_token: 'short' },
      { platform: 'ios', push_token: 'has space in it' },
      { platform: 'ios', push_token: 'x'.repeat(4097) },
      { platform: 'ios', push_token: tok(1), extra: 1 },
      [],
    ])
      assert.equal((await register(bad)).status, 400, JSON.stringify(bad).slice(0, 60))
    assert.equal((await register({ platform: 'ios', push_token: tok(1) }, cust, '')).status, 400)
    assert.equal((await call('/nope/unregister', cust, { method: 'POST' })).status, 400)
    assert.equal((await call('?bogus=1', cust)).status, 400)
    assert.equal((await rows(cust.p)).length, 0)

    // Register: tied to the current session, the token sealed and never logged
    const k = randomUUID()
    const r1 = await register({ platform: 'ios', push_token: tok(1) }, cust, k)
    assert.equal(r1.status, 201)
    const d1 = await r1.json()
    assert.equal(d1.state, 'registered')
    const row = (await rows(cust.p))[0]
    assert.deepEqual([row.id, row.session, row.platform, row.revoked_at], [d1.id, cust.id, 'ios', null])
    assert.ok(!row.token_cipher.includes(tok(1)))
    assert.equal(openToken(row.token_cipher), tok(1))
    assert.equal(
      (await (await register({ platform: 'ios', push_token: tok(1) }, cust, k)).json()).id,
      d1.id,
    )
    assert.equal((await rows(cust.p)).length, 1)
    assert.equal((await register({ platform: 'android', push_token: tok(1) }, cust, k)).status, 409)
    const audit = (await q.query(`select after_data from audit_event where target=$1`, [d1.id])).rows
    assert.equal(audit.length, 1)
    assert.ok(!JSON.stringify(audit).includes(tok(1)))
    // A second session adds a second destination; the same session or the same token replaces
    const d2 = await (await register({ platform: 'android', push_token: tok(2) }, cust2)).json()
    assert.deepEqual((await ids(cust)).sort(), [d1.id, d2.id].sort())
    const d3 = await (await register({ platform: 'ios', push_token: tok(3) }, cust)).json() // same session as d1
    assert.deepEqual((await ids(cust)).sort(), [d2.id, d3.id].sort())
    const d4 = await (await register({ platform: 'android', push_token: tok(3) }, cust2)).json() // same token as d3
    assert.deepEqual((await ids(cust)).sort(), [d4.id].sort())
    assert.equal(
      (await q.query('select count(*)::int n from push_device where actor=$1', [cust.p])).rows[0].n,
      4,
    )
    // Staff keep their own
    const ds = await (await register({ platform: 'android', push_token: tok(9) }, staff)).json()
    assert.deepEqual(await ids(staff), [ds.id])

    // List: own, active, no token
    const body = await (await call('', cust)).json()
    assert.deepEqual(Object.keys(body.items[0]).sort(), ['created_at', 'id', 'platform'])
    assert.ok(!JSON.stringify(body).includes(tok(3)))
    assert.deepEqual(await ids(other), [])
    const e1 = await (await register({ platform: 'ios', push_token: tok(4) }, cust)).json()
    const p1 = await (await call('?limit=1', cust)).json()
    assert.equal(p1.items.length, 1)
    assert.ok(p1.next_cursor)
    const p2 = await (await call('?limit=1&cursor=' + encodeURIComponent(p1.next_cursor), cust)).json()
    assert.deepEqual([p1.items[0].id, p2.items[0].id].sort(), [d4.id, e1.id].sort())

    // Unregister: only your own, once; sends are suppressed because nothing active is left
    assert.equal((await unregister(e1.id, other)).status, 404)
    assert.equal((await unregister(e1.id, staff)).status, 404)
    assert.equal((await unregister(randomUUID())).status, 404)
    assert.equal((await unregister(e1.id, cust, '')).status, 400)
    const uk = randomUUID()
    const un = await unregister(e1.id, cust, uk)
    assert.equal(un.status, 200)
    const ub = await un.json()
    assert.equal(ub.state, 'revoked')
    assert.equal((await (await unregister(e1.id, cust, uk)).json()).version, ub.version) // replay
    const gone = (await q.query('select revoked_at from push_device where id=$1', [e1.id])).rows[0]
    assert.ok(gone.revoked_at)
    assert.deepEqual(await ids(cust), [d4.id])
    const again = await unregister(e1.id)
    assert.equal(again.status, 409)
    assert.equal((await again.json()).code, 'ALREADY_REVOKED')
    assert.equal((await unregister(d4.id, cust2)).status, 200)
    assert.deepEqual(await ids(cust), [])
    // The revoked token can be registered again as a new association
    const back = await (await register({ platform: 'ios', push_token: tok(4) }, cust)).json()
    assert.notEqual(back.id, e1.id)
    assert.deepEqual(await ids(cust), [back.id])
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from push_device where actor=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    if (app) await app.close().catch(() => {})
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
