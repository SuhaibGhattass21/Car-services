require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { createHmac, randomUUID, createHash } = require('node:crypto')
const { Client } = require('pg'),
  Redis = require('ioredis')
const { createApp } = require('../dist/main')
const { dbConfig, redisOptions } = require('../dist/platform/config')
const c = require('../dist/modules/identity/domain/rules/credentials.rules')

const SECRET = 'JBSWY3DPEHPK3PXP'
const totp = (t = Date.now()) => {
  const b32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0,
    v = 0
  const out = []
  for (const ch of SECRET) {
    v = (v << 5) | b32.indexOf(ch)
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
const fp = (login) => createHash('sha256').update(login).digest('hex').slice(0, 32)
const fail = (login) => 'login:fail:' + createHash('sha256').update(login).digest('hex').slice(0, 32)

test('staff sign in: success, denial, MFA, replay, lockout', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator')),
    redis = new Redis(redisOptions())
  const tag = randomUUID().slice(0, 8),
    dept = randomUUID(),
    made = [],
    logins = []
  let role = randomUUID(),
    createdRole = false,
    app
  const staffUser = async (name, { mfa = false, active = true, privileged = false } = {}) => {
    const p = randomUUID(),
      s = randomUUID(),
      login = `${name}-${tag}`
    made.push([p, s])
    logins.push(login)
    await q.query(
      `insert into principal(id,kind,login,password_hash,mfa_secret_cipher,state) values($1,'staff',$2,$3,$4,'active')`,
      [p, login, await c.hashPassword('pw-' + name), mfa ? c.sealSecret(SECRET) : null],
    )
    await q.query(
      `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',$5)`,
      [s, p, 'E' + login, dept, active],
    )
    if (privileged)
      await q.query(
        `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now() - interval '1 day')`,
        [randomUUID(), s, role],
      )
    return login
  }
  try {
    await q.connect()
    await q.query(
      `insert into department(id,code,name_ar,name_en,active) values($1,$2,'dept','Dept',true)`,
      [dept, 'd' + tag],
    )
    const found = (await q.query(`select id from role where code='super_admin'`)).rows
    if (found.length === 0) {
      await q.query(`insert into role(id,code,label,active) values($1,'super_admin','x',true)`, [role])
      createdRole = true
    } else role = found[0].id
    const sent = []
    let down = false
    app = await createApp({
      codeSender: {
        async send(phone, code) {
          if (down) throw new Error('down')
          sent.push(code)
        },
      },
    })
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/auth/staff'
    const post = (body, key = randomUUID(), extra = {}) =>
      fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': key, ...extra },
        body: JSON.stringify(body),
      })
    const plain = await staffUser('plain'),
      inactive = await staffUser('gone', { active: false }),
      mfaUser = await staffUser('mfa', { mfa: true })

    // Step one sends a phone code and signs nobody in. Step two redeems it.
    const first = await post({ login: plain, password: 'pw-plain' })
    assert.equal(first.status, 401)
    assert.equal((await first.json()).code, 'SECOND_FACTOR_REQUIRED')
    assert.equal(sent.length, 1)
    assert.equal(
      (
        await q.query(
          `select 1 from session_record where actor=(select actor from staff where employee_no=$1)`,
          ['E' + plain],
        )
      ).rowCount,
      0,
    )
    const ok = await post({ login: plain, password: 'pw-plain', second_factor: sent.at(-1) })
    assert.equal(ok.status, 200)
    const body = await ok.json()
    assert.deepEqual(Object.keys(body).sort(), ['expires_at', 'token'])
    const sess = (
      await q.query('select mfa_at,expires_at from session_record where token_hash=$1', [
        createHash('sha256').update(body.token).digest('hex'),
      ])
    ).rows[0]
    assert(sess && sess.mfa_at !== null && new Date(sess.expires_at) > new Date())
    const audit = await q.query(`select after_data from audit_event where action='staff_sign_in'`)
    assert(audit.rows.length > 0 && !JSON.stringify(audit.rows).includes(body.token))
    assert.equal(
      (await post({ login: plain, password: 'pw-plain', second_factor: sent.at(-1) })).status,
      401,
      'a code works once',
    )

    // Wrong passwords never send a code.
    const before = sent.length
    assert.equal((await post({ login: plain, password: 'nope' })).status, 401)
    assert.equal(sent.length, before)

    // A newer code replaces the older one. Five wrong guesses burn the code.
    await post({ login: plain, password: 'pw-plain' })
    const old = sent.at(-1)
    await post({ login: plain, password: 'pw-plain' })
    const latest = sent.at(-1)
    if (old !== latest)
      assert.equal((await post({ login: plain, password: 'pw-plain', second_factor: old })).status, 401)
    await q.query(
      `update challenge set attempts=4 where actor=(select actor from staff where employee_no=$1) AND consumed_at IS NULL`,
      ['E' + plain],
    )
    await redis.del(fail(plain))
    assert.equal(
      (await post({ login: plain, password: 'pw-plain', second_factor: '000000' })).status,
      401,
    )
    assert.equal(
      (await post({ login: plain, password: 'pw-plain', second_factor: latest })).status,
      401,
      'attempts are exhausted',
    )
    await redis.del(fail(plain))

    // Delivery failure is a 503 and leaves no usable code.
    down = true
    assert.equal((await post({ login: plain, password: 'pw-plain' })).status, 503)
    down = false

    const bad = await post({ login: plain, password: 'nope' }),
      unknown = await post({ login: 'nobody-' + tag, password: 'nope' })
    assert.equal(bad.status, 401)
    assert.equal(unknown.status, 401)
    const strip = ({ correlation, ...r }) => r
    assert.deepEqual(strip(await bad.json()), strip(await unknown.json()))
    assert.equal((await post({ login: inactive, password: 'pw-gone' })).status, 401)
    assert.equal((await post({ login: plain, password: 'x', extra: 1 })).status, 400)
    assert.equal(
      (
        await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{"login":"a","password":"b"}',
        })
      ).status,
      400,
    )

    await redis.del('login:code:' + fp(plain))
    const same = randomUUID(),
      withCode = async (login, pw, key, extra) => {
        await post({ login, password: pw })
        return post({ login, password: pw, second_factor: sent.at(-1) }, key, extra)
      }
    assert.equal((await withCode(plain, 'pw-plain', same)).status, 200)
    assert.equal((await withCode(plain, 'pw-plain', same)).status, 409)

    assert.equal((await post({ login: mfaUser, password: 'pw-mfa' })).status, 401)
    assert.equal(
      (await post({ login: mfaUser, password: 'pw-mfa', second_factor: '000000' })).status,
      401,
    )
    const good = await post(
      { login: mfaUser, password: 'pw-mfa', second_factor: totp() },
      randomUUID(),
      { origin: 'https://admin.example' },
    )
    assert.equal(good.status, 200)
    assert.match(good.headers.get('set-cookie'), /session=.*HttpOnly/i)
    assert.match(good.headers.get('set-cookie'), /Secure/i)
    assert.match(good.headers.get('set-cookie'), /SameSite=Strict/i)
    assert.deepEqual(Object.keys(await good.json()), ['expires_at'])
    assert.equal(
      (await post({ login: mfaUser, password: 'pw-mfa', second_factor: totp() })).status,
      401,
      'a used code cannot be replayed',
    )

    // Privileged roles use the same phone code and no longer need an authenticator enrollment.
    const priv = await staffUser('priv', { privileged: true })
    assert.equal((await withCode(priv, 'pw-priv', randomUUID())).status, 200)

    const flood = await staffUser('flood')
    for (let i = 0; i < 5; i++)
      assert.equal((await post({ login: flood, password: 'pw-flood' })).status, 401)
    assert.equal((await post({ login: flood, password: 'pw-flood' })).status, 429)

    const lock = await staffUser('lock')
    for (let i = 0; i < 5; i++) assert.equal((await post({ login: lock, password: 'x' })).status, 401)
    assert.equal((await post({ login: lock, password: 'pw-lock' })).status, 429)
  } finally {
    if (app) await app.close()
    for (const l of logins) await redis.del(fail(l), 'login:code:' + fp(l)).catch(() => {})
    for (const [p, s] of made) {
      for (const sql of [
        'delete from audit_event where actor=$1',
        'delete from challenge where actor=$1',
        'delete from session_record where actor=$1',
      ])
        await q.query(sql, [p]).catch(() => {})
      await q.query('delete from staff_role where staff=$1', [s]).catch(() => {})
      await q.query('delete from staff where id=$1', [s]).catch(() => {})
      await q.query('delete from principal where id=$1', [p]).catch(() => {})
    }
    await q.query("delete from dedup where scope='post_auth_staff'").catch(() => {})
    if (createdRole) await q.query('delete from role where id=$1', [role]).catch(() => {})
    await q.query('delete from department where id=$1', [dept]).catch(() => {})
    await q.end().catch(() => {})
    redis.disconnect()
  }
})
