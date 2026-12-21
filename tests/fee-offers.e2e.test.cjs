require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash, codeDigest } = require('../dist/modules/identity/domain/rules/credentials.rules')
const {
  SignedCapabilities,
} = require('../dist/modules/identity/infrastructure/adapters/signed-capabilities.adapter')

test('fee offers: propose, review, publish, then accept or decline', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'fo' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    policy = randomUUID(),
    made = [],
    keys = [],
    roles = [],
    L = {
      lookups: [],
      templates: [],
      services: [],
      vehicles: [],
      requests: [],
      offers: [],
      tasks: [],
      challenges: [],
    }
  let app
  const phone = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
  const account = async (kind, grants = []) => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID(),
      customer = randomUUID(),
      ph = phone()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : 'st-' + p.slice(0, 8),
      kind === 'customer' ? ph : null,
    ])
    if (kind === 'customer')
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
        [customer, p],
      )
    else {
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + p.slice(0, 8), base],
      )
      if (grants.length) {
        const r = randomUUID()
        roles.push(r)
        await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
          r,
          'r' + r.slice(0, 12) + tag,
        ])
        for (const [op, scope] of grants)
          await q.query(
            `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
            [randomUUID(), r, op, scope],
          )
        await q.query(
          `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
          [randomUUID(), staff, r],
        )
      }
    }
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, staff, customer, phone: ph }
  }
  const lookup = async (family, parent = null) => {
    const id = randomUUID()
    L.lookups.push(id)
    await q.query(
      `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,'x','x',true)`,
      [id, family, 'c' + id.slice(0, 8), parent],
    )
    return id
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      base,
      tag,
    ])
    const org = (...ops) => ops.map((o) => [o, 'organization'])
    const ops = await account(
        'staff',
        org('get_fee_offers', 'get_fee_offers_id', 'post_fee_offers_id_publish'),
      ),
      fin = await account('staff', org('get_fee_offers', 'post_fee_offers_id_review')),
      dept = await account('staff', [
        ['get_fee_offers', 'department'],
        ['get_fee_offers_id', 'department'],
      ]),
      nobody = await account('staff'),
      cust = await account('customer'),
      cust2 = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/fee-offers'
    const signer = new SignedCapabilities()
    const get = (path, u, cap) =>
      fetch(url + path, {
        headers: {
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(cap ? { 'x-request-capability': cap } : {}),
        },
      })
    const post = (id, op, u, body, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(`${url}/${id}/${op}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.cap ? { 'x-request-capability': o.cap } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
          ...(o.match === undefined ? {} : { 'if-match': `"${o.match}"` }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const refuse = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const make = await lookup('make'),
      model = await lookup('model', make),
      category = await lookup('category')
    for (const kind of ['workflow', 'intake', 'qc']) {
      const id = randomUUID()
      L.templates.push(id)
      await q.query(
        `insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}','published')`,
        [id, kind, 't' + id.slice(0, 8)],
      )
    }
    await q.query(
      `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','draft')`,
      [policy, 'f' + tag],
    )
    const service = async (active = true) => {
      const id = randomUUID(),
        [workflow, intake, qc] = L.templates
      L.services.push(id)
      await q.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,$8)`,
        [id, 's' + id.slice(0, 8), category, workflow, intake, qc, policy, active],
      )
      return id
    }
    const vehicle = randomUUID()
    L.vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const guestPhone = phone()
    const request = async (owner, state = 'fees') => {
      const id = randomUUID()
      L.requests.push(id)
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,$4,'G','otp',$5,'app','emergency',false,'x','addr','undecided',$6)`,
        [
          id,
          'R' + id.slice(0, 12),
          owner?.customer ?? null,
          owner ? owner.phone : guestPhone,
          vehicle,
          state,
        ],
      )
      return id
    }
    const offer = async (req, o = {}) => {
      const id = randomUUID()
      L.offers.push(id)
      await q.query(
        `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          id,
          req,
          o.revision ?? 1,
          o.purpose ?? 'initial',
          o.fees ?? 500,
          o.deposit ?? 100,
          policy,
          o.by ?? ops.staff,
          o.state ?? 'draft',
        ],
      )
      if (o.parts !== false)
        for (const [d, a] of o.parts ?? [
          ['Call out', 350],
          ['Distance', 150],
        ])
          await q.query(`insert into fee_component(id,offer,description,amount) values($1,$2,$3,$4)`, [
            randomUUID(),
            id,
            d,
            a,
          ])
      return id
    }
    const row = async (id) => (await q.query('select * from fee_offer where id=$1', [id])).rows[0]
    const rGuest = await request(null),
      rCust = await request(cust),
      rDone = await request(cust, 'cancelled'),
      rOther = await request(cust)
    const cap = (r) => signer.issue(r).capability

    // Reads.
    const o1 = await offer(rCust)
    assert.equal((await get('')).status, 401)
    for (const u of [cust, nobody]) assert.equal((await get('', u)).status, 403)
    assert.equal((await get('/nope', ops)).status, 400)
    assert.equal((await get('/' + randomUUID(), ops)).status, 404)
    for (const bad of ['?limit=0', '?request=nope', '?state=bogus', '?cursor=zz'])
      assert.equal((await get(bad, ops)).status, 400, bad)
    const one = await get('/' + o1, ops)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    const rec = await one.json()
    assert.deepEqual(
      [
        rec.id,
        rec.request,
        rec.revision,
        rec.purpose,
        rec.fees,
        rec.deposit,
        rec.state,
        rec.proposed_by,
        rec.approved_by,
      ],
      [o1, rCust, 1, 'initial', 500, 100, 'draft', ops.staff, undefined],
    )
    const ids = async (qs, u = ops) => (await (await get(qs, u)).json()).items.map((i) => i.id).sort()
    assert.deepEqual(await ids('?request=' + rCust), [o1])
    assert.deepEqual(await ids(`?request=${rCust}&state=approved`), [])
    assert.deepEqual(await ids(`?proposed_by=${ops.staff}&request=${rCust}`), [o1])
    assert.deepEqual(await ids('?request=' + rCust, dept), [], 'no task, no reach')
    assert.equal((await get('/' + o1, dept)).status, 404)
    const role = randomUUID()
    roles.push(role)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [role, 'tk' + tag])
    const task = randomUUID()
    L.tasks.push(task)
    await q.query(
      `insert into task(id,department,role,request,kind,target_type,target,state) values($1,$2,$3,$4,'k','t',$5,'queued')`,
      [task, base, role, rCust, randomUUID()],
    )
    assert.deepEqual(await ids('?request=' + rCust, dept), [o1])
    assert.equal((await get('/' + o1, dept)).status, 200)

    // Review: access and shape.
    const ok = { decision: 'approve' }
    assert.equal((await post(o1, 'review', null, ok, { match: 1 })).status, 401)
    for (const u of [cust, nobody, ops])
      assert.equal((await post(o1, 'review', u, ok, { match: 1 })).status, 403)
    assert.equal((await post(o1, 'review', fin, ok, { nokey: true, match: 1 })).status, 400)
    assert.equal((await post(o1, 'review', fin, ok)).status, 400)
    for (const b of [
      undefined,
      {},
      { decision: 'maybe' },
      { decision: 'return' },
      { decision: 'return', reason: 'x', deposit: 1 },
      { decision: 'approve', extra: 1 },
      { decision: 'approve', charges: [] },
      { decision: 'approve', charges: [{ description: 'x', amount: -1 }] },
      { decision: 'approve', charges: [{ description: 'x', amount: 1.5 }] },
      { decision: 'approve', charges: [{ description: ' ', amount: 1 }] },
      { decision: 'approve', deposit: 'x' },
    ])
      assert.equal((await post(o1, 'review', fin, b, { match: 1 })).status, 400, JSON.stringify(b))
    await refuse(await post(randomUUID(), 'review', fin, ok, { match: 1 }), 404, 'NOT_FOUND')
    await refuse(await post(o1, 'review', fin, ok, { match: 5 }), 412, 'STALE_VERSION')
    // The proposer cannot approve their own offer.
    const own = await offer(rCust, { by: fin.staff, revision: 9 })
    await refuse(await post(own, 'review', fin, ok, { match: 1 }), 422, 'SELF_APPROVAL')
    await refuse(
      await post(await offer(rDone, { revision: 1 }), 'review', fin, ok, { match: 1 }),
      409,
      'REQUEST_CLOSED',
    )

    // Return, then approve as proposed.
    const ret = await offer(rCust, { revision: 2 })
    const returned = await post(
      ret,
      'review',
      fin,
      { decision: 'return', reason: 'Check distance' },
      { match: 1 },
    )
    assert.equal(returned.status, 200, JSON.stringify(await returned.clone().json()))
    assert.deepEqual(
      [(await returned.json()).state, (await row(ret)).state, (await row(ret)).reason],
      ['rejected', 'rejected', 'Check distance'],
    )
    await refuse(await post(ret, 'review', fin, ok, { match: 2 }), 409, 'INVALID_STATE')
    const key = randomUUID()
    const appr = await post(o1, 'review', fin, ok, { match: 1, key })
    assert.equal(appr.status, 200)
    const receipt = await appr.json()
    assert.deepEqual([receipt.id, receipt.version, receipt.state], [o1, 2, 'approved'])
    assert.deepEqual(
      [(await row(o1)).state, (await row(o1)).approved_by, (await row(o1)).fees.toString()],
      ['approved', fin.staff, '500'],
    )
    assert.deepEqual(
      await (await post(o1, 'review', fin, ok, { match: 1, key })).json(),
      receipt,
      'replay',
    )
    await refuse(
      await post(o1, 'review', fin, { decision: 'return', reason: 'x' }, { match: 1, key }),
      409,
      'IDEMPOTENCY_CONFLICT',
    )

    // An edit keeps the proposal and approves a new revision.
    const o2 = await offer(rCust, { revision: 3 }),
      svc = await service(),
      dead = await service(false)
    await refuse(
      await post(o2, 'review', fin, { decision: 'approve', deposit: 600 }, { match: 1 }),
      422,
      'INVALID_DEPOSIT',
    )
    await refuse(
      await post(
        o2,
        'review',
        fin,
        { decision: 'approve', charges: [{ service: dead, description: 'x', amount: 1 }] },
        { match: 1 },
      ),
      422,
      'INVALID_CHARGES',
    )
    assert.equal((await row(o2)).state, 'draft', 'refusals change nothing')
    const edit = await post(
      o2,
      'review',
      fin,
      {
        decision: 'approve',
        charges: [
          { service: svc, description: 'Call out', amount: 300 },
          { description: 'Distance', amount: 100 },
        ],
        deposit: 150,
        reason: 'Lower call out',
      },
      { match: 1 },
    )
    assert.equal(edit.status, 200, JSON.stringify(await edit.clone().json()))
    const er = await edit.json()
    assert.notEqual(er.id, o2)
    assert.deepEqual([er.version, er.state, er.related], [1, 'approved', [o2]])
    const old = await row(o2),
      fresh = await row(er.id)
    assert.deepEqual([old.state, old.fees.toString()], ['superseded', '500'])
    assert.deepEqual(
      [
        fresh.revision,
        fresh.state,
        fresh.fees.toString(),
        fresh.deposit.toString(),
        fresh.proposed_by,
        fresh.approved_by,
        fresh.reason,
      ],
      [10, 'approved', '400', '150', ops.staff, fin.staff, 'Lower call out'],
    )
    assert.equal(
      (await q.query('select count(*)::int n from fee_component where offer=$1', [er.id])).rows[0].n,
      2,
    )
    assert.equal(
      (await q.query('select count(*)::int n from fee_component where offer=$1', [o2])).rows[0].n,
      2,
      'the proposal keeps its components',
    )
    L.offers.push(er.id)
    // A deposit-only edit copies the components.
    const o3 = await offer(rOther, { revision: 5 })
    const dep = await (
      await post(o3, 'review', fin, { decision: 'approve', deposit: 50 }, { match: 1 })
    ).json()
    L.offers.push(dep.id)
    assert.equal(
      (await q.query('select count(*)::int n from fee_component where offer=$1', [dep.id])).rows[0].n,
      2,
    )
    assert.equal((await row(dep.id)).fees.toString(), '500')

    // Publish.
    assert.equal((await post(o1, 'publish', null, undefined, { match: 2 })).status, 401)
    for (const u of [cust, fin, nobody])
      assert.equal((await post(o1, 'publish', u, undefined, { match: 2 })).status, 403)
    assert.equal((await post(o1, 'publish', ops, { x: 1 }, { match: 2 })).status, 400)
    assert.equal((await post(o1, 'publish', ops, undefined)).status, 400)
    await refuse(await post(o1, 'publish', ops, undefined, { match: 9 }), 412, 'STALE_VERSION')
    await refuse(await post(o3, 'publish', ops, undefined, { match: 2 }), 409, 'INVALID_STATE')
    // Only the newest revision can be published.
    await refuse(await post(o1, 'publish', ops, undefined, { match: 2 }), 409, 'STALE_REVISION')
    const pub2 = await post(er.id, 'publish', ops, undefined, { match: 1 })
    assert.equal(pub2.status, 200, JSON.stringify(await pub2.clone().json()))
    assert.deepEqual(
      [(await pub2.json()).state, (await row(o1)).state, (await row(er.id)).state],
      ['published', 'superseded', 'published'],
    )
    // Publishing replaces earlier published terms of a lower revision.
    const pOld = await offer(rOther, { state: 'published', revision: 1 })
    assert.equal((await post(dep.id, 'publish', ops, undefined, { match: 1 })).status, 200)
    assert.deepEqual([(await row(pOld)).state, (await row(dep.id)).state], ['superseded', 'published'])

    // Summary: the owner or the request's guest, published terms only.
    const cur = er.id
    const sum = await get(`/${cur}/summary`, cust)
    assert.equal(sum.status, 200)
    const s = await sum.json()
    assert.deepEqual(
      [s.id, s.revision, s.purpose, s.fees, s.deposit, s.state, s.version],
      [cur, 10, 'initial', 400, 150, 'published', undefined],
    )
    assert.deepEqual(s.components.map((c) => [c.description, c.amount]).sort(), [
      ['Call out', 300],
      ['Distance', 100],
    ])
    assert.equal(s.components.find((c) => c.service)?.service, svc)
    assert.equal((await get(`/${cur}/summary`)).status, 401)
    assert.equal((await get(`/${cur}/summary`, ops)).status, 403)
    assert.equal((await get(`/${cur}/summary`, cust2)).status, 404)
    assert.equal(
      (await get(`/${cur}/summary`, null, cap(rGuest))).status,
      404,
      'a guest cannot see a customer offer',
    )
    const hidden = await offer(rCust, { revision: 40 })
    assert.equal((await get(`/${hidden}/summary`, cust)).status, 404, 'unpublished terms stay private')
    assert.equal((await get(`/${hidden}/summary`, null, 'junk')).status, 401)

    // Accept by a registered customer. A stale revision is refused.
    await refuse(await post(cur, 'accept', cust, { revision: 9 }), 409, 'STALE_REVISION')
    await refuse(await post(cur, 'accept', cust2, { revision: 10 }), 404, 'NOT_FOUND')
    await refuse(await post(cur, 'accept', ops, { revision: 10 }), 403, 'ROLE_DENIED')
    await refuse(await post(cur, 'accept', null, { revision: 10 }), 401, 'CAPABILITY_REQUIRED')
    assert.equal((await post(cur, 'accept', cust, { revision: 10, extra: 1 })).status, 400)
    assert.equal((await post(cur, 'accept', cust, { revision: 10, code: '1' })).status, 400)
    assert.equal((await post(cur, 'accept', cust, { revision: 10 }, { nokey: true })).status, 400)
    const dispatch = async (offerId, revision, who, code = '123456') => {
      const id = randomUUID()
      L.challenges.push(id)
      await q.query(
        `insert into challenge(id,actor,phone,purpose,target,revision,code_hash,expires_at,attempts) values($1,$2,$3,'dispatch',$4,$5,$6,now()+interval '5 minutes',0)`,
        [id, who.p ?? null, who.phone, offerId, revision, codeDigest(id, code)],
      )
      return id
    }
    const wrongOwner = await dispatch(cur, 10, { p: cust2.p, phone: cust.phone })
    await refuse(
      await post(cur, 'accept', cust, { revision: 10, challenge_id: wrongOwner, code: '123456' }),
      401,
      'INVALID_CODE',
    )
    const mine = await dispatch(cur, 10, cust)
    await refuse(
      await post(cur, 'accept', cust, { revision: 10, challenge_id: mine, code: '000000' }),
      401,
      'INVALID_CODE',
    )
    assert.equal(
      (await q.query('select attempts from challenge where id=$1', [mine])).rows[0].attempts,
      1,
    )
    assert.equal((await row(cur)).state, 'published')
    const k = randomUUID()
    const acc = await post(
      cur,
      'accept',
      cust,
      { revision: 10, challenge_id: mine, code: '123456' },
      { key: k },
    )
    assert.equal(acc.status, 200, JSON.stringify(await acc.clone().json()))
    const ar = await acc.json()
    assert.deepEqual([ar.id, ar.state, ar.related], [cur, 'accepted', [rCust]])
    const after = await row(cur)
    assert.deepEqual(
      [after.state, after.accepted_by, after.challenge, after.accepted_at !== null],
      ['accepted', cust.p, mine, true],
    )
    assert.notEqual(
      (await q.query('select consumed_at from challenge where id=$1', [mine])).rows[0].consumed_at,
      null,
    )
    assert.deepEqual(
      await (
        await post(cur, 'accept', cust, { revision: 10, challenge_id: mine, code: '123456' }, { key: k })
      ).json(),
      ar,
      'replay',
    )
    await refuse(await post(cur, 'accept', cust, { revision: 10 }), 409, 'INVALID_STATE')
    await refuse(await post(cur, 'decline', cust, { revision: 10 }), 409, 'INVALID_STATE')
    assert.equal((await get(`/${cur}/summary`, cust)).status, 200, 'accepted terms stay readable')

    // Guest: the initial offer, with the request capability and the dispatch code.
    const g1 = await offer(rGuest, { state: 'published', revision: 1 })
    const gcap = cap(rGuest)
    const gs = await get(`/${g1}/summary`, null, gcap)
    assert.equal(gs.status, 200)
    assert.equal((await get(`/${g1}/summary`, null, cap(rCust))).status, 404)
    await refuse(await post(g1, 'accept', null, { revision: 1 }, { cap: gcap }), 422, 'CODE_REQUIRED')
    await refuse(await post(g1, 'accept', null, { revision: 1 }, { cap: cap(rCust) }), 404, 'NOT_FOUND')
    await refuse(await post(g1, 'accept', null, { revision: 2 }, { cap: gcap }), 409, 'STALE_REVISION')
    const gch = await dispatch(g1, 1, { phone: guestPhone })
    await refuse(
      await post(g1, 'accept', null, { revision: 1, challenge_id: gch, code: '999999' }, { cap: gcap }),
      401,
      'INVALID_CODE',
    )
    const gk = randomUUID()
    const gacc = await post(
      g1,
      'accept',
      null,
      { revision: 1, challenge_id: gch, code: '123456' },
      { cap: gcap, key: gk },
    )
    assert.equal(gacc.status, 200, JSON.stringify(await gacc.clone().json()))
    const gr = await row(g1)
    assert.deepEqual([gr.state, gr.accepted_by, gr.challenge], ['accepted', null, gch])
    assert.equal(
      (
        await (
          await post(
            g1,
            'accept',
            null,
            { revision: 1, challenge_id: gch, code: '123456' },
            { cap: gcap, key: gk },
          )
        ).json()
      ).state,
      'accepted',
    )
    // A guest cannot take a later transport offer, or accept without a code.
    const gt = await offer(rGuest, { state: 'published', revision: 2, purpose: 'transport' })
    await refuse(await post(gt, 'accept', null, { revision: 2 }, { cap: gcap }), 403, 'ACCOUNT_REQUIRED')
    await refuse(
      await post(gt, 'decline', null, { revision: 2 }, { cap: gcap }),
      403,
      'ACCOUNT_REQUIRED',
    )
    // A used-up or closed request cannot take new terms.
    const closed = await offer(rDone, { state: 'published', revision: 7 })
    await refuse(await post(closed, 'accept', cust, { revision: 7 }), 409, 'REQUEST_CLOSED')

    // Decline.
    const d1 = await offer(rCust, { state: 'published', revision: 20 })
    for (const b of [
      undefined,
      {},
      { revision: 'x' },
      { revision: 20, reason: ' ' },
      { revision: 20, extra: 1 },
    ])
      assert.equal((await post(d1, 'decline', cust, b)).status, 400, JSON.stringify(b))
    await refuse(await post(d1, 'decline', cust2, { revision: 20 }), 404, 'NOT_FOUND')
    await refuse(await post(d1, 'decline', cust, { revision: 19 }), 409, 'STALE_REVISION')
    const dk = randomUUID()
    const dec = await post(d1, 'decline', cust, { revision: 20, reason: 'Too much' }, { key: dk })
    assert.equal(dec.status, 200, JSON.stringify(await dec.clone().json()))
    assert.deepEqual(
      [(await dec.json()).state, (await row(d1)).state, (await row(d1)).reason],
      ['rejected', 'rejected', 'Too much'],
    )
    assert.equal(
      (await (await post(d1, 'decline', cust, { revision: 20, reason: 'Too much' }, { key: dk })).json())
        .state,
      'rejected',
    )
    const g2 = await offer(rGuest, { state: 'published', revision: 30 })
    assert.equal((await post(g2, 'decline', null, { revision: 30 }, { cap: gcap })).status, 200)
    assert.equal((await row(g2)).state, 'rejected')
    assert.equal(
      (await q.query(`select count(*)::int n from audit_event where target=any($1)`, [L.offers])).rows[0]
        .n >= 8,
      true,
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const offers = (
      await q
        .query('select id from fee_offer where request=any($1)', [L.requests])
        .catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where target=any($1)', [offers])
    await run('delete from fee_component where offer=any($1)', [offers])
    await run('delete from fee_offer where id=any($1)', [offers])
    await run('delete from challenge where id=any($1)', [L.challenges])
    await run('delete from task where id=any($1)', [L.tasks])
    await run('delete from request where id=any($1)', [L.requests])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from service where id=any($1)', [L.services])
    await run('delete from template where id=any($1)', [L.templates])
    await run('delete from policy where id=$1', [policy])
    await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from department where id=$1', [base])
    await q.end().catch(() => {})
  }
})
