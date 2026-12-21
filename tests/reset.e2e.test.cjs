require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, createHash, randomBytes } = require('node:crypto')
const { Client } = require('pg'),
  Redis = require('ioredis')
const { createApp } = require('../dist/main')
const { dbConfig, redisOptions } = require('../dist/platform/config')
const c = require('../dist/modules/identity/domain/rules/credentials.rules')
const fp = (l) => createHash('sha256').update(l).digest('hex').slice(0, 32)

test('post_auth_reset consumes the recovery secret and keeps MFA', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator')),
    redis = new Redis(redisOptions())
  const tag = randomUUID().slice(0, 8),
    dept = randomUUID(),
    made = [],
    keys = [],
    sent = []
  let app
  const user = async (name, { mfa = false, active = true } = {}) => {
    const p = randomUUID(),
      s = randomUUID(),
      login = `${name}-${tag}`
    made.push([p, s, login])
    await q.query(
      `insert into principal(id,kind,login,password_hash,mfa_secret_cipher,state) values($1,'staff',$2,$3,$4,'active')`,
      [
        p,
        login,
        await c.hashPassword('old-password-' + name),
        mfa ? c.sealSecret('JBSWY3DPEHPK3PXP') : null,
      ],
    )
    await q.query(
      `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',$5)`,
      [s, p, 'E' + login, dept, active],
    )
    return { p, login, name }
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'d','D',true)`, [
      dept,
      'd' + tag,
    ])
    app = await createApp({
      codeSender: {
        async send(phone, secret) {
          sent.push(secret)
        },
      },
    })
    await app.listen(0, '127.0.0.1')
    const base = (await app.getUrl()) + '/api/v1/auth/'
    const post = (path, body, k = randomUUID()) => {
      if (k) keys.push(k)
      return fetch(base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(k ? { 'idempotency-key': k } : {}) },
        body: JSON.stringify(body),
      })
    }
    const recover = async (u) => {
      const before = sent.length
      assert.equal((await post('recover', { login: u.login })).status, 200)
      assert.equal(sent.length, before + 1)
      return sent.at(-1)
    }
    const reset = (recovery, password, k) => post('reset', { recovery, password }, k)
    const signIn = (u, password) => post('staff', { login: u.login, password })
    const NEW = 'a-brand-new-password'

    const mfa = await user('mfa', { mfa: true }),
      plain = await user('plain'),
      off = await user('off', { active: false })
    await redis.del('recover:' + fp(mfa.login), 'recover:' + fp(plain.login))

    // Input is strict and needs a key.
    for (const bad of [
      {},
      { recovery: 'x' },
      { recovery: 'x', password: 'short' },
      { recovery: '', password: NEW },
      { recovery: 'x', password: NEW, extra: 1 },
    ])
      assert.equal((await post('reset', bad)).status, 400)
    assert.equal((await post('reset', { recovery: 'x', password: NEW }, null)).status, 400)

    // An unknown secret is a uniform 401 and spends neither the key nor anything else.
    const spare = randomUUID()
    assert.equal((await reset('nope', NEW, spare)).status, 401)

    // Full flow for an account with an authenticator app.
    const secret = await recover(mfa)
    // Existing sessions, push devices and a signed-in lockout all go with the old password.
    for (let i = 0; i < 2; i++)
      await q.query(
        `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
        [randomUUID(), mfa.p, c.tokenHash(randomBytes(8).toString('hex'))],
      )
    const sess = (await q.query('select id from session_record where actor=$1 limit 1', [mfa.p])).rows[0]
      .id
    await q.query(
      `insert into push_device(id,actor,session,platform,token_cipher) values($1,$2,$3,'ios','x')`,
      [randomUUID(), mfa.p, sess],
    )
    for (let i = 0; i < 5; i++) await signIn(mfa, 'wrong')
    assert.equal((await signIn(mfa, 'wrong')).status, 429)
    const cipher = (await q.query('select mfa_secret_cipher m from principal where id=$1', [mfa.p]))
      .rows[0].m

    const r = await reset(secret, NEW, spare)
    assert.equal(r.status, 200, 'the earlier failure did not spend the key')
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
    assert.equal(rc.id, mfa.p)
    assert.equal(r.headers.get('etag'), `"${rc.version}"`)
    assert.equal(r.headers.get('cache-control'), 'no-store')
    assert.equal(
      (
        await q.query(
          'select count(*)::int n from session_record where actor=$1 AND revoked_at IS NULL',
          [mfa.p],
        )
      ).rows[0].n,
      0,
    )
    assert.equal(
      (
        await q.query('select count(*)::int n from push_device where actor=$1 AND revoked_at IS NULL', [
          mfa.p,
        ])
      ).rows[0].n,
      0,
    )
    assert.equal(
      (await q.query('select mfa_secret_cipher m from principal where id=$1', [mfa.p])).rows[0].m,
      cipher,
      'MFA untouched',
    )
    assert.equal(
      (
        await q.query(`select 1 from audit_event where actor=$1 AND action='staff_password_reset'`, [
          mfa.p,
        ])
      ).rowCount,
      1,
    )

    // The old password is dead. The new one still needs the second factor.
    assert.equal((await signIn(mfa, 'old-password-mfa')).status, 401)
    const next = await signIn(mfa, NEW)
    assert.equal(next.status, 401)
    assert.equal((await next.json()).code, 'SECOND_FACTOR_REQUIRED')
    // The lockout from the old password is cleared. Account was not locked out.
    assert.notEqual(next.status, 429)

    // A secret works once, and a reused one is refused.
    assert.equal((await reset(secret, 'another-new-password')).status, 401)

    // Accounts without an authenticator still need the phone code.
    const s2 = await recover(plain)
    assert.equal((await reset(s2, NEW)).status, 200)
    const step = await signIn(plain, NEW)
    assert.equal(step.status, 401)
    assert.equal((await step.json()).code, 'SECOND_FACTOR_REQUIRED')

    // A newer request kills the older secret. Expired secrets fail.
    const older = await recover(plain),
      newer = await recover(plain)
    assert.equal((await reset(older, NEW)).status, 401)
    await q.query(`update invitation set expires_at=now()-interval '1 second' where token_hash=$1`, [
      c.tokenHash(newer),
    ])
    assert.equal((await reset(newer, NEW)).status, 401)

    // A reused key conflicts and leaves the second secret usable.
    const s3 = await recover(plain),
      k = randomUUID()
    assert.equal((await reset(s3, NEW, k)).status, 200)
    const s4 = await recover(plain)
    assert.equal((await reset(s4, NEW, k)).status, 409)
    assert.equal((await reset(s4, NEW)).status, 200)

    // An account that has since been disabled cannot reset.
    const s5 = await recover(mfa)
    await q.query('update staff set active=false where actor=$1', [mfa.p])
    assert.equal((await reset(s5, NEW)).status, 401)
    await q.query('update staff set active=true where actor=$1', [mfa.p])
    assert.equal((await reset(s5, NEW)).status, 200, 'refusal did not consume the secret')

    // Passwords never reach replay history or the audit trail.
    const store = JSON.stringify([
      (await q.query('select result,request_hash from dedup where key=any($1)', [keys])).rows,
      (await q.query('select after_data from audit_event where actor=any($1)', [made.map((m) => m[0])]))
        .rows,
    ])
    assert.equal(store.includes(NEW), false)
    for (const s of sent) assert.equal(store.includes(s), false)
    void off
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    for (const [p, s, login] of made) {
      await redis
        .del('login:fail:' + fp(login), 'login:code:' + fp(login), 'recover:' + fp(login))
        .catch(() => {})
      for (const sql of [
        'delete from push_device where actor=$1',
        'delete from session_record where actor=$1',
        'delete from challenge where actor=$1',
        'delete from invitation where actor=$1',
        'delete from audit_event where actor=$1',
      ])
        await run(sql, [p])
      await run('delete from staff where id=$1', [s])
      await run('delete from principal where id=$1', [p])
    }
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
    redis.disconnect()
  }
})
