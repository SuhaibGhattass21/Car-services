require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('post_auth_sessions_id_revoke revokes own sessions only', { timeout: 60000 }, async () => {
  process.env.ALLOWED_ORIGINS = 'https://admin.example'
  const q = new Client(dbConfig('migrator'))
  const a = randomUUID(),
    b = randomUUID(),
    keys = []
  let app
  const phone = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
  const add = async (actor, { revoked = false, expired = false } = {}) => {
    const id = randomUUID(),
      token = randomBytes(32).toString('base64url')
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at,revoked_at) values($1,$2,'d',$3,${expired ? "now()-interval '1 minute'" : "now()+interval '1 hour'"},${revoked ? 'now()' : 'NULL'})`,
      [id, actor, tokenHash(token)],
    )
    return { id, token }
  }
  const push = async (actor, session) => {
    const id = randomUUID()
    await q.query(
      `insert into push_device(id,actor,session,platform,token_cipher) values($1,$2,$3,'ios','x')`,
      [id, actor, session],
    )
    return id
  }
  try {
    await q.connect()
    for (const p of [a, b])
      await q.query(`insert into principal(id,kind,phone,state) values($1,'customer',$2,'active')`, [
        p,
        phone(),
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
    const bearer = (t) => ({ authorization: 'Bearer ' + t })
    const revoke = (id, token, { match = '"1"', k = key(), extra = {} } = {}) =>
      call(`sessions/${id}/revoke`, 'POST', {
        ...(token ? bearer(token) : {}),
        ...(k ? { 'idempotency-key': k } : {}),
        ...(match ? { 'if-match': match } : {}),
        ...extra,
      })
    const live = async (id) =>
      (await q.query('select revoked_at is null live from session_record where id=$1', [id])).rows[0]
        .live

    const me = await add(a),
      target = await add(a),
      other = await add(a),
      foreign = await add(b),
      gone = await add(a, { revoked: true }),
      old = await add(a, { expired: true })
    const pushTarget = await push(a, target.id),
      pushOther = await push(a, other.id)

    assert.equal((await revoke(target.id, null)).status, 401)
    for (const bad of [
      revoke('not-a-uuid', me.token),
      revoke(target.id, me.token, { match: null }),
      revoke(target.id, me.token, { match: '1' }),
      revoke(target.id, me.token, { match: '"x"' }),
      revoke(target.id, me.token, { k: null }),
    ])
      assert.equal((await bad).status, 400)
    assert.equal(await live(target.id), true)

    // Not found: another account, unknown, already revoked or expired. A stale version is a 412.
    for (const id of [foreign.id, randomUUID(), gone.id, old.id])
      assert.equal((await revoke(id, me.token)).status, 404)
    assert.equal(await live(foreign.id), true)
    assert.equal((await revoke(target.id, me.token, { match: '"7"' })).status, 412)
    assert.equal(await live(target.id), true)

    let r = await revoke(target.id, me.token)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('etag'), '"2"')
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'related', 'state', 'version'])
    assert.deepEqual([rc.id, rc.version, rc.state, rc.related], [target.id, 2, 'revoked', [pushTarget]])
    assert.equal((await call('me', 'GET', bearer(target.token))).status, 401)
    assert.equal((await call('me', 'GET', bearer(me.token))).status, 200)
    const pd = (id) =>
      q.query('select revoked_at from push_device where id=$1', [id]).then((x) => x.rows[0].revoked_at)
    assert.ok(await pd(pushTarget))
    assert.equal(await pd(pushOther), null)
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='session_revoke' AND target=$2`,
          [a, target.id],
        )
      ).rowCount,
      1,
    )
    // It is gone from the list and cannot be revoked twice.
    const listed = (await (await call('sessions', 'GET', bearer(me.token))).json()).items.map(
      (i) => i.id,
    )
    assert.equal(listed.includes(target.id), false)
    assert.equal((await revoke(target.id, me.token)).status, 404)

    // A reused key conflicts and revokes nothing.
    const k = key()
    assert.equal((await revoke(other.id, me.token, { k })).status, 200)
    const spare = await add(a)
    assert.equal((await revoke(spare.id, me.token, { k })).status, 409)
    assert.equal(await live(spare.id), true)

    // Two simultaneous revokes: one wins, one finds it gone.
    const res = await Promise.all([revoke(spare.id, me.token), revoke(spare.id, me.token)])
    assert.deepEqual(res.map((x) => x.status).sort(), [200, 404])

    // Cookie sessions need CSRF. Revoking the current session clears the cookies.
    const c = await add(a),
      csrf = randomBytes(16).toString('hex')
    const site = { cookie: `session=${c.token}; csrf_token=${csrf}`, origin: 'https://admin.example' }
    const viaCookie = (id, extra) =>
      call(`sessions/${id}/revoke`, 'POST', {
        ...site,
        'idempotency-key': key(),
        'if-match': '"1"',
        ...extra,
      })
    assert.equal((await viaCookie(c.id)).status, 403)
    r = await viaCookie(c.id, { 'x-csrf-token': csrf })
    assert.equal(r.status, 200)
    assert.match(r.headers.getSetCookie().join('\n'), /session=;/)
    assert.equal((await call('me', 'GET', { cookie: site.cookie })).status, 401)

    // The caller may revoke the session they are using.
    assert.equal((await revoke(me.id, me.token)).status, 200)
    assert.equal((await call('me', 'GET', bearer(me.token))).status, 401)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from push_device where actor=any($1)', [[a, b]])
    await run('delete from audit_event where actor=any($1)', [[a, b]])
    await run('delete from session_record where actor=any($1)', [[a, b]])
    await run('delete from principal where id=any($1)', [[a, b]])
    await run('delete from dedup where key=any($1)', [keys])
    await q.end().catch(() => {})
  }
})
