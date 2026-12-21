require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, createHash, randomBytes } = require('node:crypto')
const { Client } = require('pg'),
  Redis = require('ioredis')
const { createApp } = require('../dist/main')
const { dbConfig, redisOptions } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')
const throttle = (phone) => 'otp:phone:' + createHash('sha256').update(phone).digest('hex').slice(0, 32)
const phoneOf = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')

test('customer login and registration code verification', { timeout: 60000 }, async () => {
  process.env.ALLOWED_ORIGINS = 'https://admin.example'
  const q = new Client(dbConfig('migrator')),
    redis = new Redis(redisOptions())
  const tag = randomUUID().slice(0, 8),
    phones = [],
    keys = [],
    make = randomUUID(),
    model = randomUUID(),
    vehicle = randomUUID(),
    sent = []
  let app
  const phone = () => {
    const p = phoneOf()
    phones.push(p)
    return p
  }
  const seedRequest = async (guest, over = {}) => {
    const id = randomUUID(),
      r = {
        verified: 'now()',
        state: 'submitted',
        owner: null,
        ...over,
      }
    await q.query(
      `insert into request(id,ref,owner,guest_phone,contact_name,verified_at,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,$4,'G',${r.verified},'otp',$5,'app','scheduled',false,'x','addr','undecided',$6)`,
      [id, 'R' + randomUUID().slice(0, 12), r.owner, guest, vehicle, r.state],
    )
    return id
  }
  try {
    await q.connect()
    for (const [id, code] of [
      [make, 'mk'],
      [model, 'md'],
    ])
      await q.query(
        `insert into lookup(id,family,code,label_en,label_ar,active) values($1,'vtest',$2,'x','x',true)`,
        [id, code + tag],
      )
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    app = await createApp({
      codeSender: {
        async send(p, code) {
          sent.push({ phone: p, code })
        },
      },
    })
    await app.listen(0, '127.0.0.1')
    const base = (await app.getUrl()) + '/api/v1/auth/'
    const call = async (path, body, headers = {}, method = 'POST') =>
      fetch(base + path, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    const key = () => {
      const k = randomUUID()
      keys.push(k)
      return k
    }
    const challenge = async (p, purpose) => {
      const r = await call('challenges', { phone: p, purpose }, { 'idempotency-key': key() })
      assert.equal(r.status, 200)
      return (await r.json()).challenge_id
    }
    const lastCode = (p) => sent.filter((s) => s.phone === p).at(-1)?.code
    const verify = (id, code, extra = {}, headers = {}) =>
      call('verify', { challenge_id: id, code, ...extra }, { 'idempotency-key': key(), ...headers })

    // Input is strict and needs a key.
    for (const bad of [
      {},
      { challenge_id: 'x', code: '123456' },
      { challenge_id: randomUUID(), code: '12' },
      { challenge_id: randomUUID(), code: '123456', extra: 1 },
      { challenge_id: randomUUID(), code: '123456', full_name: '' },
    ])
      assert.equal((await call('verify', bad, { 'idempotency-key': key() })).status, 400)
    assert.equal((await call('verify', { challenge_id: randomUUID(), code: '123456' })).status, 400)
    assert.equal((await verify(randomUUID(), '123456')).status, 401)

    // Registration: a missing name does not spend the code. Guest requests on the phone are bound.
    const fresh = phone()
    const mine = await seedRequest(fresh),
      unverified = await seedRequest(fresh, { verified: 'NULL' }),
      cancelled = await seedRequest(fresh, { state: 'cancelled' }),
      other = await seedRequest(phone())
    const reg = await challenge(fresh, 'register')
    const code = lastCode(fresh)
    assert.equal((await verify(reg, code)).status, 422)
    let r = await verify(reg, code, { full_name: '  Sara Ali ' }, { origin: 'https://admin.example' })
    assert.equal(r.status, 200)
    assert.match(r.headers.get('set-cookie'), /session=.*HttpOnly/i)
    assert.deepEqual(Object.keys(await r.json()), ['expires_at'])
    const cust = (
      await q.query(
        `select p.id actor,p.state,p.verified_at,c.id customer,c.full_name,c.source from principal p join customer c on c.actor=p.id where p.phone=$1`,
        [fresh],
      )
    ).rows[0]
    assert.equal(cust.state, 'active')
    assert.equal(cust.full_name, 'Sara Ali')
    assert.equal(cust.source, 'app')
    assert.ok(cust.verified_at)
    const owners = async () =>
      Object.fromEntries(
        (
          await q.query('select id,owner from request where id=any($1)', [
            [mine, unverified, cancelled, other],
          ])
        ).rows.map((x) => [x.id, x.owner]),
      )
    assert.deepEqual(await owners(), {
      [mine]: cust.customer,
      [unverified]: null,
      [cancelled]: null,
      [other]: null,
    })
    assert.equal((await verify(reg, code, { full_name: 'Again' })).status, 401, 'a code works once')

    // Wrong codes burn attempts; five kill the challenge even for the right code.
    const burn = await challenge(fresh, 'login')
    const right = lastCode(fresh)
    const wrong = right === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i++) assert.equal((await verify(burn, wrong)).status, 401)
    assert.equal((await verify(burn, right)).status, 401)

    // Login rotates the presented session. The key is bound to the challenge.
    await redis.del(throttle(fresh))
    const old = randomBytes(32).toString('base64url')
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'t',$3,now()+interval '1 hour')`,
      [randomUUID(), cust.actor, tokenHash(old)],
    )
    const lg = await challenge(fresh, 'login')
    r = await verify(lg, lastCode(fresh), {}, { authorization: 'Bearer ' + old })
    assert.equal(r.status, 200)
    const { token } = await r.json()
    assert.ok(token)
    const me = (t) => call('me', undefined, { authorization: 'Bearer ' + t }, 'GET')
    assert.equal((await me(old)).status, 401, 'the presented session was rotated out')
    const who = await (await me(token)).json()
    assert.deepEqual([who.actor_id, who.roles], [cust.actor, []])
    const audit = await q.query(
      `select 1 from audit_event where actor=$1 AND action='customer_sign_in'`,
      [cust.actor],
    )
    assert.equal(audit.rowCount, 1)

    // Replaying a key spends nothing: the second challenge stays usable.
    await redis.del(throttle(fresh))
    const a = await challenge(fresh, 'login'),
      codeA = lastCode(fresh)
    const k = randomUUID()
    keys.push(k)
    const send = (id, c) => call('verify', { challenge_id: id, code: c }, { 'idempotency-key': k })
    assert.equal((await send(a, codeA)).status, 200)
    const b = await challenge(fresh, 'login')
    assert.equal((await send(b, lastCode(fresh))).status, 409)
    assert.equal((await verify(b, lastCode(fresh))).status, 200)

    // Login for an unknown phone cannot be verified. A phone registered after the code was sent is refused.
    const ghost = phone()
    const gid = await challenge(ghost, 'login')
    assert.equal(
      sent.some((s) => s.phone === ghost),
      false,
    )
    assert.equal((await verify(gid, '123456')).status, 401)
    const racer = phone(),
      rid = await challenge(racer, 'register')
    await q.query(`insert into principal(id,kind,phone,state) values($1,'customer',$2,'active')`, [
      randomUUID(),
      racer,
    ])
    assert.equal((await verify(rid, lastCode(racer), { full_name: 'X' })).status, 409)
    assert.equal(
      (
        await q.query('select 1 from customer c join principal p on p.id=c.actor where p.phone=$1', [
          racer,
        ])
      ).rowCount,
      0,
    )

    // Suspended customers cannot sign in with a valid code.
    await q.query(`update principal set state='suspended' where phone=$1`, [fresh])
    await redis.del(throttle(fresh))
    const sus = await challenge(fresh, 'login')
    assert.equal((await verify(sus, lastCode(fresh) ?? '000000')).status, 401)
  } finally {
    if (app) await app.close()
    const ps = (
      await q.query('select id from principal where phone=any($1)', [phones]).catch(() => ({ rows: [] }))
    ).rows.map((x) => x.id)
    const run = (sql, args) => q.query(sql, args).catch(() => {})
    await run('delete from request where vehicle=$1', [vehicle])
    for (const sql of [
      'delete from audit_event where actor=any($1)',
      'delete from session_record where actor=any($1)',
      'delete from challenge where actor=any($1)',
      'delete from customer where actor=any($1)',
    ])
      await run(sql, [ps])
    await run('delete from challenge where phone=any($1)', [phones])
    await run('delete from principal where id=any($1)', [ps])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from vehicle where id=$1', [vehicle])
    await run('delete from lookup where id=any($1)', [[make, model]])
    for (const p of phones) await redis.del(throttle(p)).catch(() => {})
    await q.end().catch(() => {})
    redis.disconnect()
  }
})
