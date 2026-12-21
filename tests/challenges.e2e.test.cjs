require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, createHash } = require('node:crypto')
const { Client } = require('pg'),
  Redis = require('ioredis')
const { createApp } = require('../dist/main')
const { dbConfig, redisOptions } = require('../dist/platform/config')
const c = require('../dist/modules/identity/domain/rules/credentials.rules')
const throttle = (phone) => 'otp:phone:' + createHash('sha256').update(phone).digest('hex').slice(0, 32)
const phoneOf = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')

test('public login and register challenges', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator')),
    redis = new Redis(redisOptions())
  const known = phoneOf(),
    stranger = phoneOf(),
    flood = phoneOf(),
    p = randomUUID(),
    sent = [],
    owned = [],
    usedKeys = []
  let app,
    broken = false
  try {
    await q.connect()
    await q.query(`insert into principal(id,kind,phone,state) values($1,'customer',$2,'active')`, [
      p,
      known,
    ])
    app = await createApp({
      codeSender: {
        async send(phone, code) {
          if (broken) throw new Error('down')
          sent.push({ phone, code })
        },
      },
    })
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/auth/challenges'
    // Other files use the same scope at the same time, so cleanup removes only this file's own keys.
    const post = (body, key = randomUUID()) =>
      fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': (usedKeys.push(key), key) },
        body: JSON.stringify(body),
      })

    for (const bad of [
      { phone: '0100', purpose: 'login' },
      { phone: known, purpose: 'nope' },
      { phone: known, purpose: 'quote' },
      { phone: known, purpose: 'login', extra: 1 },
    ])
      assert.equal((await post(bad)).status, 400)
    assert.equal(
      (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))
        .status,
      400,
    )
    assert.equal((await post({ phone: known, purpose: 'step_up' })).status, 401)
    assert.equal(
      (await post({ phone: known, purpose: 'quote', target: randomUUID(), revision: 1 })).status,
      401,
    )

    const a = await post({ phone: known, purpose: 'login' }),
      b = await post({ phone: stranger, purpose: 'login' })
    assert.equal(a.status, 200)
    assert.equal(b.status, 200)
    const ab = await a.json(),
      bb = await b.json()
    assert.deepEqual(Object.keys(ab).sort(), ['challenge_id', 'expires_at'])
    assert.deepEqual(Object.keys(bb).sort(), Object.keys(ab).sort())
    assert.deepEqual(
      sent.map((s) => s.phone),
      [known],
      'only the known customer is texted',
    )
    const row = (
      await q.query('select actor,code_hash,purpose from challenge where id=$1', [ab.challenge_id])
    ).rows[0]
    assert.equal(row.actor, p)
    assert.equal(row.code_hash, c.codeDigest(ab.challenge_id, sent[0].code))
    assert.equal(
      (await q.query('select actor from challenge where id=$1', [bb.challenge_id])).rows[0].actor,
      null,
    )

    // A new challenge replaces the open one.
    const again = await (await post({ phone: known, purpose: 'login' })).json()
    const open = (
      await q.query(
        'select id from challenge where phone=$1 and consumed_at is null and expires_at>now()',
        [known],
      )
    ).rows
    assert.deepEqual(
      open.map((r) => r.id),
      [again.challenge_id],
    )

    // Registration: stranger is texted, a registered phone is not.
    sent.length = 0
    assert.equal((await post({ phone: stranger, purpose: 'register' })).status, 200)
    assert.equal((await post({ phone: known, purpose: 'register' })).status, 200)
    assert.deepEqual(
      sent.map((s) => s.phone),
      [stranger],
    )

    // Idempotency
    const key = randomUUID(),
      first = await (await post({ phone: stranger, purpose: 'register' }, key)).json(),
      replay = await post({ phone: stranger, purpose: 'register' }, key)
    assert.deepEqual(await replay.json(), first)
    assert.equal((await post({ phone: stranger, purpose: 'login' }, key)).status, 409)

    // Delivery failure rolls back and surfaces
    const down = phoneOf()
    owned.push(down)
    await q.query(`insert into principal(id,kind,phone,state) values($1,'customer',$2,'active')`, [
      randomUUID(),
      down,
    ])
    broken = true
    assert.equal((await post({ phone: down, purpose: 'login' })).status, 503)
    broken = false
    assert.equal((await q.query('select 1 from challenge where phone=$1', [down])).rows.length, 0)
    await redis.del(throttle(down))

    for (let i = 0; i < 5; i++)
      assert.equal((await post({ phone: flood, purpose: 'register' })).status, 200)
    assert.equal((await post({ phone: flood, purpose: 'register' })).status, 429)
    await redis.del(throttle(flood))
  } finally {
    if (app) await app.close()
    for (const ph of [known, stranger, flood]) await redis.del(throttle(ph)).catch(() => {})
    await q.query("delete from challenge where phone like '+2010%' and actor is null").catch(() => {})
    await q.query('delete from challenge where actor=$1', [p]).catch(() => {})
    await q
      .query(`delete from challenge where phone = any($1)`, [[known, stranger, flood, ...owned]])
      .catch(() => {})
    await q
      .query(`delete from principal where phone = any($1)`, [[known, stranger, flood, ...owned]])
      .catch(() => {})
    await q.query('delete from dedup where key=any($1)', [usedKeys]).catch(() => {})
    await q.end().catch(() => {})
    redis.disconnect()
  }
})
