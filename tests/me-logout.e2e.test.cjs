require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('get_auth_me and post_auth_logout', { timeout: 60000 }, async () => {
  process.env.ALLOWED_ORIGINS = 'https://admin.example'
  const q = new Client(dbConfig('migrator'))
  const dept = randomUUID(),
    role = randomUUID(),
    roleCode = 'tr-' + role.slice(0, 8),
    staffP = randomUUID(),
    staffId = randomUUID(),
    cust = randomUUID(),
    ops = ['get_auth_me', 'get_catalog_zeta'].map((o) => o + '_' + role.slice(0, 6))
  const sessions = []
  let app
  const session = async (actor, { expires = "now() + interval '1 hour'" } = {}) => {
    const id = randomUUID(),
      token = randomBytes(32).toString('base64url')
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'t',$3,${expires})`,
      [id, actor, tokenHash(token)],
    )
    sessions.push(id)
    return { id, token }
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'d','D',true)`, [
      dept,
      'd-' + dept.slice(0, 8),
    ])
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [role, roleCode])
    for (const o of ops)
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'own',true)`,
        [randomUUID(), role, o],
      )
    await q.query(`insert into principal(id,kind,login,state) values($1,'staff',$2,'active')`, [
      staffP,
      'ml-' + staffP,
    ])
    await q.query(`insert into principal(id,kind,phone,state) values($1,'customer',$2,'active')`, [
      cust,
      '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'),
    ])
    await q.query(
      `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
      [staffId, staffP, 'E' + staffId.slice(0, 8), dept],
    )
    await q.query(
      `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now() - interval '1 day')`,
      [randomUUID(), staffId, role],
    )
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const base = (await app.getUrl()) + '/api/v1/auth/'
    const call = (path, method, headers = {}) =>
      fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers } })
    const bearer = (t) => ({ authorization: 'Bearer ' + t })

    // Anonymous callers are refused with a Problem body.
    let r = await call('me', 'GET')
    assert.equal(r.status, 401)
    assert.equal((await r.json()).code, 'SESSION_REQUIRED')
    assert.equal((await call('logout', 'POST', { 'idempotency-key': randomUUID() })).status, 401)

    // Staff see their active roles and the operations those roles grant.
    const s1 = await session(staffP)
    r = await call('me', 'GET', bearer(s1.token))
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('cache-control'), 'no-store')
    const me = await r.json()
    assert.deepEqual(Object.keys(me).sort(), ['actor_id', 'expires_at', 'permissions', 'roles'])
    assert.equal(me.actor_id, staffP)
    assert.deepEqual(me.roles, [roleCode])
    assert.deepEqual(me.permissions, [...ops].sort())
    assert.ok(new Date(me.expires_at) > new Date())

    // An ended role stops granting at once.
    await q.query(
      "update staff_role set ends=now() - interval '1 second', starts=now() - interval '2 days' where staff=$1",
      [staffId],
    )
    const me2 = await (await call('me', 'GET', bearer(s1.token))).json()
    assert.deepEqual([me2.roles, me2.permissions], [[], []])
    await q.query('update staff_role set ends=null where staff=$1', [staffId])

    // Customers have no staff roles.
    const sc = await session(cust)
    const cm = await (await call('me', 'GET', bearer(sc.token))).json()
    assert.deepEqual([cm.actor_id, cm.roles, cm.permissions], [cust, [], []])

    // Logout needs a key, revokes only the caller's session and records an audit event.
    assert.equal((await call('logout', 'POST', bearer(s1.token))).status, 400)
    const s2 = await session(staffP)
    const key = randomUUID()
    r = await call('logout', 'POST', { ...bearer(s1.token), 'idempotency-key': key })
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
    assert.equal(rc.id, s1.id)
    assert.equal(rc.state, 'revoked')
    assert.equal(rc.version, 2)
    assert.equal((await call('me', 'GET', bearer(s1.token))).status, 401)
    assert.equal((await call('me', 'GET', bearer(s2.token))).status, 200)
    const audit = await q.query(`select 1 from audit_event where action='sign_out' AND target=$1`, [
      s1.id,
    ])
    assert.equal(audit.rowCount, 1)
    // Retrying with the dead token is refused; reusing the key with a live session is a conflict.
    assert.equal(
      (await call('logout', 'POST', { ...bearer(s1.token), 'idempotency-key': key })).status,
      401,
    )
    assert.equal(
      (await call('logout', 'POST', { ...bearer(s2.token), 'idempotency-key': key })).status,
      409,
    )
    assert.equal((await call('me', 'GET', bearer(s2.token))).status, 200)

    // Cookie sessions must pass CSRF; success clears both cookies.
    const s3 = await session(staffP),
      csrf = randomBytes(16).toString('hex')
    const cookie = `session=${s3.token}; csrf_token=${csrf}`
    const site = { cookie, origin: 'https://admin.example' }
    assert.equal((await call('me', 'GET', { cookie })).status, 200)
    assert.equal(
      (await call('logout', 'POST', { ...site, 'idempotency-key': randomUUID() })).status,
      403,
    )
    r = await call('logout', 'POST', {
      ...site,
      'x-csrf-token': csrf,
      'idempotency-key': randomUUID(),
    })
    assert.equal(r.status, 200)
    const set = r.headers.getSetCookie().join('\n')
    assert.match(set, /session=;/)
    assert.match(set, /csrf_token=;/)
    assert.equal((await call('me', 'GET', { cookie })).status, 401)
  } finally {
    if (app) await app.close()
    {
      for (const sql of [
        'delete from audit_event where actor=$1',
        'delete from session_record where actor=$1',
      ])
        for (const a of [staffP, cust]) await q.query(sql, [a]).catch(() => {})
      await q.query('delete from staff_role where staff=$1', [staffId]).catch(() => {})
      await q.query('delete from staff where id=$1', [staffId]).catch(() => {})
      for (const a of [staffP, cust])
        await q.query('delete from principal where id=$1', [a]).catch(() => {})
      await q.query('delete from grant_rule where role=$1', [role]).catch(() => {})
      await q.query('delete from role where id=$1', [role]).catch(() => {})
      await q.query('delete from department where id=$1', [dept]).catch(() => {})
      await q.query("delete from dedup where scope='post_auth_logout'").catch(() => {})
      await q.end().catch(() => {})
    }
  }
})
