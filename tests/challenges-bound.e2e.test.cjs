require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes, createHash } = require('node:crypto')
const { Client } = require('pg'),
  Redis = require('ioredis')
const { createApp } = require('../dist/main')
const { dbConfig, redisOptions } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')
const throttle = (p) => 'otp:phone:' + createHash('sha256').update(p).digest('hex').slice(0, 32)
const phoneOf = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')

test('dispatch, quote and step_up challenges', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator')),
    redis = new Redis(redisOptions())
  const tag = 'bc' + randomUUID().slice(0, 8),
    dept = randomUUID(),
    staffId = randomUUID(),
    staffP = randomUUID(),
    make = randomUUID(),
    model = randomUUID(),
    vehicle = randomUUID(),
    policy = randomUUID(),
    made = [],
    keys = [],
    phones = [],
    sent = [],
    ids = { requests: [], offers: [], jobs: [], quotes: [] }
  let app,
    down = false
  const phone = () => {
    const p = phoneOf()
    phones.push(p)
    return p
  }
  const customer = async () => {
    const p = randomUUID(),
      c = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      ph = phone()
    made.push(p)
    await q.query(`insert into principal(id,kind,phone,state) values($1,'customer',$2,'active')`, [
      p,
      ph,
    ])
    await q.query(
      `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
      [c, p],
    )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, c, token, phone: ph }
  }
  const request = async (owner, guest, verified = true) => {
    const id = randomUUID()
    ids.requests.push(id)
    await q.query(
      `insert into request(id,ref,owner,guest_phone,contact_name,verified_at,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,$4,'G',${verified ? 'now()' : 'NULL'},'otp',$5,'app','scheduled',false,'x','addr','undecided','fees')`,
      [id, 'R' + randomUUID().slice(0, 12), owner, guest, vehicle],
    )
    return id
  }
  const offer = async (req, revision, state, purpose = 'initial') => {
    const id = randomUUID()
    ids.offers.push(id)
    await q.query(
      `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,$3,$4,0,0,$5,$6,$7)`,
      [id, req, revision, purpose, policy, staffId, state],
    )
    return id
  }
  const job = async (req, owner) => {
    const id = randomUUID()
    ids.jobs.push(id)
    await q.query(
      `insert into job(id,ref,request,vehicle,owner,coordinator,state) values($1,$2,$3,$4,$5,$6,'confirmed')`,
      [id, 'J' + randomUUID().slice(0, 12), req, vehicle, owner, staffId],
    )
    return id
  }
  const quote = async (
    jobId,
    revision,
    state,
    { expires = "now()+interval '1 day'", digest = 'dg-' + revision } = {},
  ) => {
    const id = randomUUID()
    ids.quotes.push(id)
    await q.query(
      `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,digest,state)
 values($1,$2,$3,$4,'repair',$5,${expires},'t','EGP',0,0,0,0,0,0,0,0,$6,$7)`,
      [id, jobId, 'Q' + randomUUID().slice(0, 12), revision, policy, digest, state],
    )
    return id
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'d','D',true)`, [
      dept,
      tag,
    ])
    await q.query(`insert into principal(id,kind,login,state) values($1,'staff',$2,'active')`, [
      staffP,
      'st-' + tag,
    ])
    made.push(staffP)
    await q.query(
      `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
      [staffId, staffP, 'E' + tag, dept],
    )
    const staffToken = randomBytes(32).toString('base64url')
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), staffP, tokenHash(staffToken)],
    )
    for (const [id, code] of [
      [make, 'mk'],
      [model, 'md'],
    ])
      await q.query(
        `insert into lookup(id,family,code,label_en,label_ar,active) values($1,'btest',$2,'x','x',true)`,
        [id, code + tag],
      )
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    await q.query(
      `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','draft')`,
      [policy, 'f' + tag],
    )

    const A = await customer(),
      B = await customer(),
      G = phone()
    const rA = await request(A.c, A.phone),
      rB = await request(B.c, B.phone),
      rG = await request(null, G),
      rU = await request(null, phone(), false)
    const offA = await offer(rA, 1, 'published'),
      offAT = await offer(rA, 2, 'published', 'transport'),
      offADraft = await offer(rA, 3, 'draft'),
      offB = await offer(rB, 1, 'published'),
      offG = await offer(rG, 1, 'published'),
      offGT = await offer(rG, 2, 'published', 'transport'),
      offU = await offer(rU, 1, 'published')
    const jA = await job(rA, A.c),
      jB = await job(rB, B.c)
    const qA = await quote(jA, 3, 'published'),
      qDraft = await quote(jA, 4, 'draft'),
      qOld = await quote(jA, 5, 'published', { expires: "now()-interval '1 minute'" }),
      qB = await quote(jB, 1, 'published')

    app = await createApp({
      codeSender: {
        async send(p, code) {
          if (down) throw new Error('down')
          sent.push({ phone: p, code })
        },
      },
      capabilities: {
        async resolve(t) {
          return (
            { 'cap-g': { request: rG }, 'cap-u': { request: rU }, 'cap-a': { request: rA } }[t] ?? null
          )
        },
      },
    })
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/auth/challenges'
    const ask = async (body, { who, cap, key = randomUUID(), fresh = true } = {}) => {
      keys.push(key)
      if (fresh) for (const p of phones) await redis.del(throttle(p))
      return fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': key,
          ...(who ? { authorization: 'Bearer ' + who.token } : {}),
          ...(cap ? { 'x-request-capability': cap } : {}),
        },
        body: JSON.stringify(body),
      })
    }
    const row = async (id) => (await q.query('select * from challenge where id=$1', [id])).rows[0]
    const staff = { token: staffToken }

    // step_up: customer session only, own phone only, no target.
    assert.equal((await ask({ phone: A.phone, purpose: 'step_up' })).status, 401)
    assert.equal((await ask({ phone: A.phone, purpose: 'step_up' }, { who: staff })).status, 403)
    assert.equal(
      (await ask({ phone: A.phone, purpose: 'step_up', target: randomUUID() }, { who: A })).status,
      400,
    )
    assert.equal((await ask({ phone: B.phone, purpose: 'step_up' }, { who: A })).status, 422)
    let r = await ask({ phone: A.phone, purpose: 'step_up' }, { who: A })
    assert.equal(r.status, 200)
    const su = await r.json()
    assert.deepEqual(Object.keys(su).sort(), ['challenge_id', 'expires_at'])
    assert.equal(sent.at(-1).phone, A.phone)
    let c = await row(su.challenge_id)
    assert.deepEqual(
      [c.actor, c.purpose, c.target, c.revision, c.attempts],
      [A.p, 'step_up', null, null, 0],
    )
    assert.equal(sent.filter((s) => s.phone === B.phone).length, 0)

    // quote: own published, current, unexpired quotation. Its digest is copied into the challenge.
    const quoteBody = (target, revision, ph = A.phone) => ({
      phone: ph,
      purpose: 'quote',
      target,
      revision,
    })
    assert.equal((await ask(quoteBody(qA, 3))).status, 401)
    assert.equal(
      (await ask(quoteBody(qA, 3), { cap: 'cap-a' })).status,
      401,
      'a guest capability is not enough for a quote',
    )
    assert.equal((await ask(quoteBody(qA, 3), { who: staff })).status, 403)
    assert.equal(
      (await ask(quoteBody(qA, 3, B.phone), { who: B })).status,
      404,
      'someone else quotation',
    )
    assert.equal((await ask(quoteBody(randomUUID(), 3), { who: A })).status, 404)
    const stale = await ask(quoteBody(qA, 2), { who: A })
    assert.deepEqual([stale.status, (await stale.json()).code], [409, 'STALE_REVISION'])
    for (const id of [qDraft, qOld]) {
      const rv = id === qDraft ? 4 : 5
      const x = await ask(quoteBody(id, rv), { who: A })
      assert.deepEqual([x.status, (await x.json()).code], [422, 'NOT_ACTIONABLE'])
    }
    assert.equal((await ask(quoteBody(qA, 3, B.phone), { who: A })).status, 422)
    const before = sent.length
    r = await ask(quoteBody(qA, 3), { who: A })
    assert.equal(r.status, 200)
    const qc = await r.json()
    assert.equal(sent.length, before + 1)
    c = await row(qc.challenge_id)
    assert.deepEqual([c.actor, c.purpose, c.target, c.revision, c.digest], [A.p, 'quote', qA, 3, 'dg-3'])
    // A new code replaces the open one for the same target, but not other purposes.
    r = await ask(quoteBody(qA, 3), { who: A })
    const qc2 = await r.json()
    assert.ok(new Date((await row(qc.challenge_id)).expires_at) <= new Date())
    assert.ok(new Date((await row(qc2.challenge_id)).expires_at) > new Date())
    assert.ok(new Date((await row(su.challenge_id)).expires_at) > new Date())

    // dispatch for the owner: the offer id and revision bind the code. Transport offers are fine for owners.
    const dispatch = (target, revision, ph) => ({ phone: ph, purpose: 'dispatch', target, revision })
    assert.equal((await ask(dispatch(offA, 1, A.phone))).status, 401)
    assert.equal((await ask(dispatch(offA, 1, B.phone), { who: B })).status, 404)
    assert.equal((await ask(dispatch(offA, 2, A.phone), { who: A })).status, 409)
    assert.equal((await ask(dispatch(offADraft, 3, A.phone), { who: A })).status, 422)
    assert.equal((await ask(dispatch(offA, 1, A.phone), { who: A })).status, 200)
    r = await ask(dispatch(offAT, 2, A.phone), { who: A })
    assert.equal(r.status, 200)
    c = await row((await r.json()).challenge_id)
    assert.deepEqual(
      [c.actor, c.purpose, c.target, c.revision, c.digest],
      [A.p, 'dispatch', offAT, 2, null],
    )

    // dispatch for a guest holding the request capability.
    r = await ask(dispatch(offG, 1, G), { cap: 'cap-g' })
    assert.equal(r.status, 200)
    c = await row((await r.json()).challenge_id)
    assert.deepEqual([c.actor, c.phone, c.target], [null, G, offG])
    assert.equal(sent.at(-1).phone, G)
    assert.equal((await ask(dispatch(offG, 1, G), { cap: 'nope' })).status, 401, 'unknown capability')
    assert.equal(
      (await ask(dispatch(offA, 1, A.phone), { cap: 'cap-g' })).status,
      404,
      'another request',
    )
    const tr = await ask(dispatch(offGT, 2, G), { cap: 'cap-g' })
    assert.deepEqual([tr.status, (await tr.json()).code], [403, 'ACCOUNT_REQUIRED'])
    assert.equal(
      (await ask(dispatch(offG, 1, phone()), { cap: 'cap-g' })).status,
      422,
      'wrong phone for the request',
    )
    assert.equal(
      (await ask(dispatch(offU, 1, phones.at(-1)), { cap: 'cap-u' })).status,
      422,
      'unverified contact',
    )
    assert.equal((await ask({ phone: G, purpose: 'step_up' }, { cap: 'cap-g' })).status, 401)

    // Replays return the same challenge. The key is bound to the caller and content.
    const k = randomUUID(),
      body = quoteBody(qA, 3)
    const first = await (await ask(body, { who: A, key: k })).json()
    const mails = sent.length
    const again = await ask(body, { who: A, key: k, fresh: false })
    assert.deepEqual(await again.json(), first)
    assert.equal(sent.length, mails, 'a replay sends nothing')
    assert.equal(
      (
        await ask(quoteBody(qA, 3, A.phone).revision === 3 ? dispatch(offA, 1, A.phone) : body, {
          who: A,
          key: k,
        })
      ).status,
      409,
    )
    assert.equal((await ask(body, { who: B, key: k })).status, 409, 'another caller cannot read it back')

    // A failed send leaves nothing behind and keeps the key. Sends share the per-phone throttle.
    const k2 = randomUUID(),
      count = async () =>
        (
          await q.query(`select count(*)::int n from challenge where actor=$1 AND purpose='dispatch'`, [
            B.p,
          ])
        ).rows[0].n
    down = true
    assert.equal((await ask(dispatch(offB, 1, B.phone), { who: B, key: k2 })).status, 503)
    down = false
    assert.equal(await count(), 0)
    assert.equal((await ask(dispatch(offB, 1, B.phone), { who: B, key: k2 })).status, 200)
    for (let i = 0; i < 4; i++) await ask(dispatch(offB, 1, B.phone), { who: B, fresh: false })
    assert.equal((await ask(dispatch(offB, 1, B.phone), { who: B, fresh: false })).status, 429)
    void qB
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const cid = (
      await q
        .query('select id from challenge where phone=any($1) OR target=any($2)', [
          phones,
          [...ids.offers, ...ids.quotes],
        ])
        .catch(() => ({ rows: [] }))
    ).rows.map((x) => x.id)
    await run(
      `delete from audit_event where target=any($1) OR actor=any($2)
 OR (action='challenge_issue' AND after_data->>'target'=any($3))`,
      [cid, made, [...ids.offers, ...ids.quotes]],
    )
    await run('delete from challenge where id=any($1)', [cid])
    await run('delete from quotation where id=any($1)', [ids.quotes])
    await run('delete from job where id=any($1)', [ids.jobs])
    await run('delete from fee_offer where id=any($1)', [ids.offers])
    await run('delete from request where id=any($1)', [ids.requests])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where id=$1', [staffId])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from policy where id=$1', [policy])
    await run('delete from vehicle where id=$1', [vehicle])
    await run('delete from lookup where id=any($1)', [[make, model]])
    await run('delete from department where id=$1', [dept])
    await run('delete from dedup where key=any($1)', [keys])
    for (const p of phones) await redis.del(throttle(p)).catch(() => {})
    await q.end().catch(() => {})
    redis.disconnect()
  }
})
