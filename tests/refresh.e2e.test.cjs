require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('post_auth_refresh rotates the session once', { timeout: 60000 }, async () => {
  process.env.ALLOWED_ORIGINS = 'https://admin.example'
  const q = new Client(dbConfig('migrator'))
  const p = randomUUID(),
    keys = []
  let app
  const session = async ({ mfa = false, expires = "now() + interval '1 hour'" } = {}) => {
    const token = randomBytes(32).toString('base64url')
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at,mfa_at) values($1,$2,'dev-x',$3,${expires},${mfa ? 'now()' : 'NULL'})`,
      [randomUUID(), p, tokenHash(token)],
    )
    return token
  }
  try {
    await q.connect()
    await q.query(`insert into principal(id,kind,phone,state) values($1,'customer',$2,'active')`, [
      p,
      '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'),
    ])
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const base = (await app.getUrl()) + '/api/v1/auth/'
    const key = () => {
      const k = randomUUID()
      keys.push(k)
      return k
    }
    const call = (path, method, headers = {}) =>
      fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers } })
    const refresh = (headers) => call('refresh', 'POST', { 'idempotency-key': key(), ...headers })
    const bearer = (t) => ({ authorization: 'Bearer ' + t })

    assert.equal((await refresh()).status, 401)
    const old = await session({ mfa: true })
    assert.equal((await call('refresh', 'POST', bearer(old))).status, 400, 'key is required')
    assert.equal((await call('me', 'GET', bearer(old))).status, 200, 'a rejected call keeps the session')

    let r = await refresh(bearer(old))
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('cache-control'), 'no-store')
    const out = await r.json()
    assert.deepEqual(Object.keys(out).sort(), ['expires_at', 'token'])
    assert.notEqual(out.token, old)
    assert.equal((await call('me', 'GET', bearer(old))).status, 401, 'the old token is dead')
    r = await call('me', 'GET', bearer(out.token))
    assert.equal(r.status, 200)
    assert.ok(new Date((await r.json()).expires_at) > new Date(Date.now() + 60 * 60000), 'fresh expiry')
    const rows = (
      await q.query(
        `select device,mfa_at,revoked_at from session_record where actor=$1 order by created_at`,
        [p],
      )
    ).rows
    assert.equal(rows.length, 2)
    assert.ok(rows[0].revoked_at && !rows[1].revoked_at)
    assert.equal(rows[1].device, 'dev-x')
    assert.ok(rows[1].mfa_at, 'the second factor carries over')
    assert.equal(
      (await q.query(`select 1 from audit_event where actor=$1 AND action='session_refresh'`, [p]))
        .rowCount,
      1,
    )

    // The old token cannot refresh again. A reused key on a live session conflicts and rotates nothing.
    assert.equal((await refresh(bearer(old))).status, 401)
    const k = randomUUID()
    keys.push(k)
    assert.equal(
      (await call('refresh', 'POST', { ...bearer(out.token), 'idempotency-key': k })).status,
      200,
    )
    const live = (
      await q.query(`select count(*)::int n from session_record where actor=$1 AND revoked_at IS NULL`, [
        p,
      ])
    ).rows[0].n
    const other = await session()
    assert.equal((await call('refresh', 'POST', { ...bearer(other), 'idempotency-key': k })).status, 409)
    assert.equal((await call('me', 'GET', bearer(other))).status, 200)
    assert.equal(live, 1)

    // An expired session is not an actor at all.
    assert.equal(
      (await refresh(bearer(await session({ expires: "now() - interval '1 second'" })))).status,
      401,
    )

    // Cookie sessions need CSRF, get fresh cookies and no token in the body.
    const c = await session(),
      csrf = randomBytes(16).toString('hex')
    const site = { cookie: `session=${c}; csrf_token=${csrf}`, origin: 'https://admin.example' }
    assert.equal((await refresh(site)).status, 403)
    r = await refresh({ ...site, 'x-csrf-token': csrf })
    assert.equal(r.status, 200)
    assert.deepEqual(Object.keys(await r.json()), ['expires_at'])
    const set = r.headers.getSetCookie().join('\n')
    assert.match(set, /session=[^;]+.*HttpOnly/i)
    assert.match(set, /csrf_token=[^;]+/)
    assert.equal((await call('me', 'GET', { cookie: site.cookie })).status, 401)

    // Concurrent refreshes of one token: exactly one wins.
    const race = await session()
    const res = await Promise.all([refresh(bearer(race)), refresh(bearer(race)), refresh(bearer(race))])
    assert.deepEqual(res.map((x) => x.status).sort(), [200, 401, 401])
  } finally {
    if (app) await app.close()
    const run = (sql, a) => q.query(sql, a).catch(() => {})
    await run('delete from audit_event where actor=$1', [p])
    await run('delete from session_record where actor=$1', [p])
    await run('delete from principal where id=$1', [p])
    await run('delete from dedup where key=any($1)', [keys])
    await q.end().catch(() => {})
  }
})
