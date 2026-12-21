require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes, createHmac, createHash } = require('node:crypto')
const { Client } = require('pg'),
  Redis = require('ioredis')
const { createApp } = require('../dist/main')
const { dbConfig, redisOptions } = require('../dist/platform/config')
const c = require('../dist/modules/identity/domain/rules/credentials.rules')

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const newSecret = () => Array.from(randomBytes(20), (b) => B32[b & 31]).join('')
const totp = (secret, t = Date.now()) => {
  let bits = 0,
    v = 0
  const out = []
  for (const ch of secret) {
    v = (v << 5) | B32.indexOf(ch)
    bits += 5
    if (bits >= 8) {
      out.push((v >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  const ctr = Buffer.alloc(8)
  ctr.writeBigUInt64BE(BigInt(Math.floor(t / 30000)))
  const h = createHmac('sha1', Buffer.from(out)).update(ctr).digest(),
    o = h[19] & 15
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0')
}
// A code from a time step that is inside the server window and not in `used`, so a step rollover cannot collide.
const unused = (secret, used) => {
  const now = Math.floor(Date.now() / 30000)
  const step = [now - 1, now + 1, now].find((x) => !used.includes(x))
  return totp(secret, step * 30000)
}
const stepOf = (secret, code) => c.matchTotp(secret, code, Date.now())
const fp = (l) => createHash('sha256').update(l).digest('hex').slice(0, 32)

test('post_auth_mfa_enroll binds an authenticator app', { timeout: 60000 }, async () => {
  process.env.ALLOWED_ORIGINS = 'https://admin.example'
  const q = new Client(dbConfig('migrator')),
    redis = new Redis(redisOptions())
  const tag = randomUUID().slice(0, 8),
    dept = randomUUID(),
    made = [],
    keys = [],
    cust = randomUUID()
  let app
  const staff = async (name) => {
    const p = randomUUID(),
      s = randomUUID(),
      login = `${name}-${tag}`,
      token = randomBytes(32).toString('base64url')
    made.push([p, s, login])
    await q.query(
      `insert into principal(id,kind,login,password_hash,state) values($1,'staff',$2,$3,'active')`,
      [p, login, await c.hashPassword('long-enough-password')],
    )
    await q.query(
      `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
      [s, p, 'E' + login, dept],
    )
    const sid = randomUUID()
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [sid, p, c.tokenHash(token)],
    )
    return { p, login, token, sid }
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'d','D',true)`, [
      dept,
      'd' + tag,
    ])
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const base = (await app.getUrl()) + '/api/v1/auth/'
    const call = (path, body, headers = {}, k = randomUUID()) => {
      if (k) keys.push(k)
      return fetch(base + path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(k ? { 'idempotency-key': k } : {}),
          ...headers,
        },
        body: JSON.stringify(body),
      })
    }
    const bearer = (u) => ({ authorization: 'Bearer ' + u.token })
    const enroll = (u, body, k) => call('mfa/enroll', body, bearer(u), k)
    const a = await staff('a'),
      b = await staff('b'),
      lone = await staff('lone')
    const state = async (u) =>
      (
        await q.query(
          `select p.mfa_secret_cipher m, s.mfa_at from principal p join session_record s ON s.actor=p.id where p.id=$1`,
          [u.p],
        )
      ).rows[0]

    // Needs a session, a staff account, strict input and a key.
    const secret = newSecret()
    assert.equal((await call('mfa/enroll', { enrollment: secret, code: totp(secret) })).status, 401)
    await q.query(
      `insert into principal(id,kind,phone,state) values($1,'customer','+201055500011','active')`,
      [cust],
    )
    const ctoken = randomBytes(32).toString('base64url')
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), cust, c.tokenHash(ctoken)],
    )
    assert.equal(
      (
        await call(
          'mfa/enroll',
          { enrollment: secret, code: totp(secret) },
          { authorization: 'Bearer ' + ctoken },
        )
      ).status,
      403,
    )
    for (const bad of [
      {},
      { enrollment: secret },
      { enrollment: 'SHORT', code: '123456' },
      { enrollment: '1'.repeat(20), code: '123456' },
      { enrollment: secret, code: '12345' },
      { enrollment: secret, code: '123456', extra: 1 },
    ])
      assert.equal((await enroll(a, bad)).status, 400)
    assert.equal((await enroll(a, { enrollment: secret, code: totp(secret) }, null)).status, 400)

    // A wrong code changes nothing.
    const wrong = totp(secret) === '000000' ? '111111' : '000000'
    assert.equal((await enroll(a, { enrollment: secret, code: wrong })).status, 422)
    let st = await state(a)
    assert.deepEqual([st.m, st.mfa_at], [null, null])

    // The right code stores the sealed secret and marks this session second-factor verified.
    const k = randomUUID()
    const codeA = totp(secret),
      stepA = stepOf(secret, codeA)
    let r = await enroll(a, { enrollment: secret, code: codeA }, k)
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([rc.id, rc.state], [a.p, 'enrolled'])
    assert.equal(r.headers.get('etag'), `"${rc.version}"`)
    st = await state(a)
    assert.equal(c.openSecret(st.m), secret)
    assert.ok(st.mfa_at)
    assert.notEqual(st.m, secret, 'stored sealed')
    assert.equal(
      (await q.query(`select 1 from audit_event where actor=$1 AND action='mfa_enroll'`, [a.p]))
        .rowCount,
      1,
    )

    // A second enrollment cannot replace it, even with a valid code from another step.
    const other = newSecret(),
      otherCode = unused(other, [stepA]),
      stepO = stepOf(other, otherCode)
    assert.equal((await enroll(a, { enrollment: other, code: otherCode })).status, 409)
    assert.equal(c.openSecret((await state(a)).m), secret)

    // The code that enrolled cannot sign in. A later one can, and the app is now required.
    const si = (extra) => call('staff', { login: a.login, password: 'long-enough-password', ...extra })
    const need = await si({})
    assert.equal(need.status, 401)
    assert.equal((await need.json()).code, 'SECOND_FACTOR_REQUIRED')
    assert.equal((await si({ second_factor: codeA })).status, 401, 'enrollment code is spent')
    assert.equal((await si({ second_factor: unused(secret, [stepA, stepO]) })).status, 200)

    // Spaces, dashes and lower case in the secret are accepted. A reused key conflicts and enrolls nothing.
    const s2 = newSecret(),
      pretty = s2
        .toLowerCase()
        .replace(/(.{4})/g, '$1 ')
        .trim()
    const codeB = totp(s2),
      stepB = stepOf(s2, codeB)
    assert.equal((await enroll(b, { enrollment: pretty, code: codeB }, k)).status, 409)
    assert.equal((await state(b)).m, null)
    assert.equal((await enroll(b, { enrollment: pretty, code: unused(s2, [stepB]) })).status, 200)
    assert.equal(c.openSecret((await state(b)).m), s2)

    // Cookie sessions need CSRF.
    const s3 = newSecret(),
      csrf = randomBytes(8).toString('hex')
    const cookieToken = randomBytes(32).toString('base64url')
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), lone.p, c.tokenHash(cookieToken)],
    )
    const site = {
      cookie: `session=${cookieToken}; csrf_token=${csrf}`,
      origin: 'https://admin.example',
    }
    assert.equal((await call('mfa/enroll', { enrollment: s3, code: totp(s3) }, site)).status, 403)
    assert.equal(
      (await call('mfa/enroll', { enrollment: s3, code: totp(s3) }, { ...site, 'x-csrf-token': csrf }))
        .status,
      200,
    )

    // The secret never reaches replay history or the audit trail.
    const store = JSON.stringify([
      (await q.query('select result,request_hash from dedup where key=any($1)', [keys])).rows,
      (await q.query('select after_data from audit_event where actor=any($1)', [made.map((m) => m[0])]))
        .rows,
    ])
    for (const s of [secret, s2, s3, pretty]) assert.equal(store.includes(s), false)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    for (const [p, s, login] of made) {
      await redis.del('login:fail:' + fp(login)).catch(() => {})
      for (const sql of [
        'delete from session_record where actor=$1',
        'delete from audit_event where actor=$1',
      ])
        await run(sql, [p])
      await run('delete from staff where id=$1', [s])
      await run('delete from principal where id=$1', [p])
    }
    await run('delete from session_record where actor=$1', [cust])
    await run('delete from principal where id=$1', [cust])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
    redis.disconnect()
  }
})
