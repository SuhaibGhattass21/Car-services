require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('legs: plan, read and move a leg', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'rp' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    deptB = randomUUID(),
    policy = randomUUID(),
    made = [],
    assets = [],
    keys = [],
    roles = [],
    providers = [],
    L = {
      lookups: [],
      templates: [],
      services: [],
      vehicles: [],
      requests: [],
      jobs: [],
      items: [],
      works: [],
      holds: [],
      custody: [],
      subs: [],
      qcs: [],
      invoices: [],
      payments: [],
      tasks: [],
      owns: [],
      reps: [],
      offers: [],
    }
  let app
  const account = async (kind, grants = []) => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      id = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : 'st-' + p.slice(0, 8),
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
    ])
    if (kind === 'customer')
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
        [id, p],
      )
    else {
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [id, p, 'E' + p.slice(0, 8), dept],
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
          [randomUUID(), id, r],
        )
      }
    }
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, id }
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
      dept,
      tag,
    ])
    const ops = await account('staff', [
        ['get_legs', 'organization'],
        ['get_legs_id', 'organization'],
        ['post_legs', 'organization'],
        ['post_legs_id_transition', 'organization'],
      ]),
      driver = await account('staff', [['post_legs_id_transition', 'assigned']]),
      driver2 = await account('staff', [['post_legs_id_transition', 'assigned']]),
      crew = await account('staff', []),
      nobody = await account('staff'),
      owner = await account('customer'),
      rep = await account('customer'),
      stranger = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/requests'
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
    const newService = async () => {
      const svc = randomUUID(),
        [workflow, intake, qc] = L.templates
      L.services.push(svc)
      await q.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,true)`,
        [svc, 's' + svc.slice(0, 8), category, workflow, intake, qc, policy],
      )
      return svc
    }
    const vehicle = randomUUID()
    L.vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const job = async (o = {}) => {
      const req = randomUUID(),
        id = randomUUID()
      L.requests.push(req)
      L.jobs.push(id)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed')`,
        [req, 'R' + req.slice(0, 12), o.vehicle ?? vehicle],
      )
      let custody = null
      if (o.custody) {
        custody = randomUUID()
        L.custody.push(custody)
        await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),$3)`, [
          custody,
          o.vehicle ?? vehicle,
          o.custody,
        ])
      }
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,custody,state) values($1,$2,$3,$4,$5,$6,$7)`,
        [
          id,
          'J' + id.slice(0, 12),
          req,
          o.vehicle ?? vehicle,
          o.coordinator ?? ops.id,
          custody,
          o.state ?? 'active',
        ],
      )
      return { id, req }
    }
    let plates = 0
    const newVehicle = async () => {
      const id = randomUUID()
      L.vehicles.push(id)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4||$5)`,
        [id, make, model, tag, ++plates],
      )
      return id
    }
    const work = async (j, state, qc = []) => {
      const item = randomUUID(),
        id = randomUUID()
      L.items.push(item)
      L.works.push(id)
      await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
        item,
        j.req,
        await newService(),
      ])
      await q.query(`insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s',$5)`, [
        id,
        'W' + id.slice(0, 12),
        j.id,
        item,
        state,
      ])
      for (const [result, critical, age] of qc ?? []) {
        const sub = randomUUID(),
          rep = randomUUID()
        L.subs.push(sub)
        L.qcs.push(rep)
        await q.query(`insert into submission(id,template,work,captured) values($1,$2,$3,now())`, [
          sub,
          L.templates[2],
          id,
        ])
        await q.query(
          `insert into qc_report(id,work,form,method,reviewer,findings,critical,result,created_at) values($1,$2,$3,'remote',$4,'f',$5,$6,now()-($7::int*interval '1 minute'))`,
          [rep, id, sub, ops.id, critical, result, age],
        )
      }
      return id
    }
    const row = async (id) => (await q.query('select * from job where id=$1', [id])).rows[0]

    const req = async (ownerId, state = 'submitted', o = {}) => {
      const id = randomUUID()
      L.requests.push(id)
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state,creator)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','pickup',$5,$6)`,
        [id, 'R' + id.slice(0, 12), ownerId, vehicle, state, o.creator ?? null],
      )
      return id
    }

    const base = url.replace('/requests', '/legs')
    const send = (path, b, u, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(base + path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
          ...(o.match ? { 'if-match': `"${o.match}"` } : {}),
        },
        body: JSON.stringify(b),
      })
    }
    const get = (path, u) =>
      fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const refuse2 = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const when = (mins) => new Date(Date.now() - mins * 60000).toISOString()
    const rowOf = async (id) => (await q.query('select * from handover where id=$1', [id])).rows[0]
    const verOf = async (id) => (await rowOf(id)).version
    const assetOf = async (o = {}) => {
      const id = randomUUID()
      assets.push(id)
      await q.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/jpeg',10,'x',$4)`,
        [id, o.owner === undefined ? ops.p : o.owner, 'ek/' + id, o.state ?? 'clean'],
      )
      return id
    }
    const exceptionOf = async (state) => {
      const id = randomUUID()
      await q.query(
        `insert into exception_record(id,target_type,target,revision,action,requester,reason,state) values($1,'handover',$2,0,'missing_evidence',$3,$4,$5)`,
        [id, randomUUID(), ops.id, 'ex' + tag, state],
      )
      return id
    }
    // A job with its own vehicle and custody, owned by the customer, coordinated by the crew member.
    const world = async (state, o = {}) => {
      const vehicle = await newVehicle()
      const j = await job({ custody: state, vehicle, coordinator: o.coordinator ?? crew.id })
      await q.query('update request set owner=$1 where id=$2', [o.owner ?? owner.id, j.req])
      const custody = (await q.query('select custody from job where id=$1', [j.id])).rows[0].custody
      return { ...j, vehicle, custody }
    }
    const draftOf = async (w, o = {}) => {
      const id = randomUUID()
      const f = {
        kind: 'pickup',
        lat: null,
        lon: null,
        pin_at: null,
        mileage: 1200,
        fuel_pct: 50,
        exterior: 'Scratch on door',
        interior: 'Clean',
        damage: 'None other',
        belongings: 'Umbrella',
        keys: 'Two keys',
        note: null,
        exception: null,
        state: 'draft',
        ...o,
      }
      await q.query(
        `insert into handover(id,custody,job,kind,from_party,to_party,location,captured,lat,lon,pin_at,mileage,fuel_pct,exterior,interior,damage,belongings,keys,note,exception,state)
 values($1,$2,$3,$4,'Customer','Driver','Smouha',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          id,
          w.custody,
          w.id,
          f.kind,
          when(10),
          f.lat,
          f.lon,
          f.pin_at,
          f.mileage,
          f.fuel_pct,
          f.exterior,
          f.interior,
          f.damage,
          f.belongings,
          f.keys,
          f.note,
          f.exception,
          f.state,
        ],
      )
      return id
    }
    const submit = async (id, b, u = ops, o = {}) =>
      send(`/${id}/submit`, b, u, { match: o.match ?? (await verOf(id)), ...o })
    const verify = async (id, b, u = ops, o = {}) =>
      send(`/${id}/verify`, b, u, { match: o.match ?? (await verOf(id)), ...o })
    const fresh = () => ({ pin_at: when(1), lat: 31.2, lon: 29.9 })
    const seal = async (id, extra = {}) => {
      const photo = await assetOf()
      const r = await submit(id, { evidence: [photo], ...fresh(), ...extra })
      assert.equal(r.status, 200, JSON.stringify(await r.clone().json()))
      return photo
    }
    const signAs = async (id, u, o = {}) => {
      const proof = await assetOf({ owner: u.p })
      return send(`/${id}/sign`, { digest: o.digest ?? (await rowOf(id)).digest, proof }, u)
    }
    const dist = randomUUID(),
      team = randomUUID()
    await q.query(`insert into district(id,code,name,boundary,active) values($1,$2,'D','{}',true)`, [
      dist,
      'dc' + tag,
    ])
    await q.query(`insert into team(id,district,name,skills,status) values($1,$2,$3,'[]','busy')`, [
      team,
      dist,
      'tm' + tag,
    ])
    const dispatchOf = async (jobId, o = {}) => {
      const id = randomUUID()
      await q.query(
        `insert into dispatch(id,job,team,district,engineer,driver,origin,readiness,assigned,state)
 values($1,$2,$3,$4,$5,$6,'Depot','{}',now(),'accepted')`,
        [id, jobId, team, dist, null, o.driver ?? null],
      )
      return id
    }
    let rev = 0
    const offerOf = async (w, state) => {
      const id = randomUUID()
      await q.query(
        `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,$3,'transport',0,0,$4,$5,$6)`,
        [id, w.req, ++rev, policy, ops.id, state],
      )
      L.offers.push(id)
      return id
    }
    const wA = await world('held', { coordinator: ops.id }),
      wB = await world('held', { coordinator: ops.id }),
      wC = await world('held', { coordinator: ops.id })
    const dA = await dispatchOf(wA.id, { driver: driver.id }),
      dB = await dispatchOf(wB.id)
    const accepted = await offerOf(wA, 'accepted'),
      published = await offerOf(wA, 'published'),
      otherOffer = await offerOf(wB, 'accepted')
    const goodLeg = (w, o = {}) => ({
      job: w.id,
      custody: w.custody,
      kind: 'pickup',
      mode: 'drive',
      origin: 'Customer home',
      destination: 'Workshop',
      planned: new Date(Date.now() + 3600000).toISOString(),
      ...o,
    })
    const plan = (b, u = ops, o = {}) => send('', b, u, o)
    const move = async (id, b, u = ops, o = {}) =>
      send(`/${id}/transition`, b, u, { match: o.match ?? (await legOf(id)).version, ...o })
    const legOf = async (id) => (await q.query('select * from leg where id=$1', [id])).rows[0]
    const g = (r) => r.json()
    const made1 = async (w, o = {}) => {
      const r = await plan(goodLeg(w, o))
      assert.equal(r.status, 200, JSON.stringify(await r.clone().json()))
      return (await g(r)).id
    }
    // Planning: authentication, validation, grants, references.
    assert.equal((await plan(goodLeg(wA), null)).status, 401)
    for (const bad of [
      null,
      [],
      { ...goodLeg(wA), extra: 1 },
      { ...goodLeg(wA), job: 'x' },
      { ...goodLeg(wA), custody: undefined },
      { ...goodLeg(wA), kind: 'fly' },
      { ...goodLeg(wA), mode: 'walk' },
      { ...goodLeg(wA), origin: ' ' },
      { ...goodLeg(wA), destination: 'Customer home' },
      { ...goodLeg(wA), planned: 'tomorrow' },
      { ...goodLeg(wA), dispatch: 5 },
      { ...goodLeg(wA), offer: 'nope' },
    ])
      assert.equal((await plan(bad)).status, 400, JSON.stringify(bad))
    assert.equal((await plan(goodLeg(wA), ops, { nokey: true })).status, 400)
    for (const u of [nobody, owner]) assert.equal((await plan(goodLeg(wA), u)).status, 403)
    await refuse2(await plan(goodLeg(wA, { job: randomUUID() })), 404, 'NOT_FOUND')
    await refuse2(await plan(goodLeg(wA, { custody: wB.custody })), 422, 'JOB_NOT_IN_CUSTODY')
    await refuse2(await plan(goodLeg(wA, { dispatch: dB })), 422, 'INVALID_DISPATCH')
    await refuse2(await plan(goodLeg(wA, { offer: otherOffer })), 422, 'INVALID_OFFER')
    await q.query(`update fee_offer set state='rejected' where id=$1`, [otherOffer])
    await refuse2(await plan(goodLeg(wB, { offer: otherOffer })), 422, 'INVALID_OFFER')
    // A leg is planned once, and replays give the same answer.
    const key = randomUUID()
    const body1 = goodLeg(wA, { dispatch: dA, offer: accepted })
    const c1 = await plan(body1, ops, { key })
    assert.equal(c1.status, 200)
    const r1 = await g(c1)
    assert.deepEqual([r1.version, r1.state, r1.related], [1, 'planned', [wA.id, wA.custody]])
    assert.equal(c1.headers.get('etag'), '"1"')
    assert.deepEqual(await g(await plan(body1, ops, { key })), r1)
    await refuse2(await plan({ ...body1, mode: 'tow' }, ops, { key }), 409, 'IDEMPOTENCY_CONFLICT')
    const L1 = r1.id
    // Reading.
    const one = await get(`/${L1}`, ops)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    const lb = await g(one)
    assert.deepEqual(
      [lb.job, lb.custody, lb.dispatch, lb.offer, lb.kind, lb.mode, lb.state],
      [wA.id, wA.custody, dA, accepted, 'pickup', 'drive', 'planned'],
    )
    for (const k of ['departure', 'arrival', 'started', 'finished']) assert.ok(!(k in lb), k)
    assert.equal((await get(`/${L1}`)).status, 401)
    assert.equal((await get('/nope', ops)).status, 400)
    for (const u of [nobody, owner, driver]) assert.equal((await get(`/${L1}`, u)).status, 403)
    await refuse2(await get(`/${randomUUID()}`, ops), 404, 'NOT_FOUND')
    const L2 = await made1(wA, { offer: published }),
      L3 = await made1(wA),
      LB = await made1(wB)
    const ids = async (qs, u = ops) => (await g(await get(qs, u))).items.map((i) => i.id)
    assert.deepEqual(await ids(`?job=${wA.id}`), [L1, L2, L3])
    assert.deepEqual(await ids(`?job=${wB.id}`), [LB])
    assert.deepEqual(await ids(`?job=${wA.id}&dispatch=${dA}`), [L1])
    assert.deepEqual(await ids(`?job=${wA.id}&offer=${published}`), [L2])
    assert.deepEqual(await ids(`?custody=${wA.custody}&state=planned`), [L1, L2, L3])
    assert.deepEqual(await ids(`?job=${wA.id}&state=moving`), [])
    assert.deepEqual(await ids(`?job=${wA.id}&departure=${randomUUID()}`), [])
    for (const qs of ['?state=x', '?job=x', '?foo=1', '?limit=0'])
      assert.equal((await get(qs, ops)).status, 400, qs)
    assert.equal((await get('', nobody)).status, 403)
    const pg = await g(await get(`?job=${wA.id}&limit=2`, ops))
    assert.deepEqual(
      pg.items.map((i) => i.id),
      [L1, L2],
    )
    const pg2 = await g(
      await get(`?job=${wA.id}&limit=2&cursor=${encodeURIComponent(pg.next_cursor)}`, ops),
    )
    assert.deepEqual(
      pg2.items.map((i) => i.id),
      [L3],
    )
    assert.equal(
      (await get(`?job=${wB.id}&limit=2&cursor=${encodeURIComponent(pg.next_cursor)}`, ops)).status,
      400,
    )
    // Transitions: input checks.
    for (const bad of [
      null,
      {},
      { event: 'fly' },
      { event: 'authorize', handover: randomUUID() },
      { event: 'authorize', reason: 'x' },
      { event: 'cancel' },
      { event: 'cancel', reason: ' ' },
      { event: 'depart', handover: 'x' },
      { event: 'depart', extra: 1 },
    ])
      assert.equal((await move(L1, bad)).status, 400, JSON.stringify(bad))
    assert.equal((await move(L1, { event: 'authorize' }, null)).status, 401)
    assert.equal(
      (await send(`/${L1}/transition`, { event: 'authorize' }, ops, { nomatch: true })).status,
      400,
    )
    for (const u of [nobody, owner])
      assert.equal((await move(L1, { event: 'authorize' }, u)).status, 403)
    await refuse2(await move(randomUUID(), { event: 'authorize' }, ops, { match: 1 }), 404, 'NOT_FOUND')
    await refuse2(await move(L1, { event: 'authorize' }, driver2), 404, 'NOT_FOUND')
    await refuse2(await move(L1, { event: 'authorize' }, driver), 403, 'EVENT_NOT_ALLOWED')
    await refuse2(await move(L1, { event: 'cancel', reason: 'no' }, driver), 403, 'EVENT_NOT_ALLOWED')
    await refuse2(await move(L1, { event: 'authorize' }, ops, { match: 9 }), 412, 'STALE_VERSION')
    for (const e of ['depart', 'arrive', 'complete'])
      await refuse2(await move(L1, { event: e }), 409, 'WRONG_LEG_STATE')
    // Authorizing needs an accepted fee offer.
    await refuse2(await move(L2, { event: 'authorize' }), 422, 'FEES_NOT_ACCEPTED')
    await refuse2(await move(L3, { event: 'authorize' }), 422, 'FEES_NOT_ACCEPTED')
    const auth = await move(L1, { event: 'authorize' })
    assert.equal(auth.status, 200)
    const ar = await g(auth)
    assert.deepEqual([ar.version, ar.state, ar.related], [2, 'authorized', [wA.id, wA.custody]])
    assert.equal(auth.headers.get('etag'), '"2"')
    await refuse2(await move(L1, { event: 'authorize' }), 409, 'WRONG_LEG_STATE')
    // Departing needs a verified handover of this job and custody.
    const hDepart = await draftOf(wA, { kind: 'pickup', state: 'verified' }),
      hDraft = await draftOf(wA, { kind: 'workshop' }),
      hOther = await draftOf(wC, { kind: 'pickup', state: 'verified' })
    await refuse2(await move(L1, { event: 'depart' }, driver), 422, 'HANDOVER_REQUIRED')
    await refuse2(await move(L1, { event: 'depart', handover: hOther }, driver), 422, 'INVALID_HANDOVER')
    await refuse2(
      await move(L1, { event: 'depart', handover: randomUUID() }, driver),
      422,
      'INVALID_HANDOVER',
    )
    await refuse2(
      await move(L1, { event: 'depart', handover: hDraft }, driver),
      409,
      'HANDOVER_NOT_VERIFIED',
    )
    const depKey = randomUUID()
    const dep = await move(L1, { event: 'depart', handover: hDepart }, driver, { key: depKey, match: 2 })
    assert.equal(dep.status, 200, JSON.stringify(await dep.clone().json()))
    const dr = await g(dep)
    assert.deepEqual([dr.version, dr.state], [3, 'moving'])
    assert.deepEqual(
      await g(await move(L1, { event: 'depart', handover: hDepart }, driver, { key: depKey, match: 2 })),
      dr,
    )
    const mv = await legOf(L1)
    assert.deepEqual(
      [mv.departure, mv.state, mv.started !== null, mv.finished],
      [hDepart, 'moving', true, null],
    )
    // Arriving needs a sealed packet of the same job with a recorded location.
    const here = { lat: 31.2, lon: 29.9, pin_at: new Date().toISOString() }
    const hArrive = await draftOf(wA, { kind: 'workshop', state: 'pending', ...here }),
      hNoPin = await draftOf(wA, { kind: 'internal', state: 'pending' })
    await refuse2(await move(L1, { event: 'arrive' }, driver), 422, 'HANDOVER_REQUIRED')
    await refuse2(
      await move(L1, { event: 'arrive', handover: hDepart }, driver),
      422,
      'INVALID_HANDOVER',
    )
    await refuse2(await move(L1, { event: 'arrive', handover: hOther }, driver), 422, 'INVALID_HANDOVER')
    await refuse2(
      await move(L1, { event: 'arrive', handover: hDraft }, driver),
      409,
      'HANDOVER_NOT_SEALED',
    )
    await refuse2(
      await move(L1, { event: 'arrive', handover: hNoPin }, driver),
      409,
      'LOCATION_REQUIRED',
    )
    await refuse2(await move(L1, { event: 'cancel', reason: 'late' }), 409, 'WRONG_LEG_STATE')
    const arr = await move(L1, { event: 'arrive', handover: hArrive }, driver)
    assert.equal(arr.status, 200, JSON.stringify(await arr.clone().json()))
    assert.deepEqual((await g(arr)).state, 'arrived')
    assert.equal((await legOf(L1)).arrival, hArrive)
    // Completing needs the arrival receipt verified.
    await refuse2(await move(L1, { event: 'complete' }, driver), 409, 'RECEIPT_NOT_VERIFIED')
    await q.query(`update handover set state='verified' where id=$1`, [hArrive])
    const done = await move(L1, { event: 'complete' }, driver)
    assert.equal(done.status, 200)
    assert.equal((await g(done)).state, 'completed')
    const fin = await legOf(L1)
    assert.deepEqual([fin.state, fin.finished !== null, fin.version], ['completed', true, 5])
    for (const e of ['cancel', 'authorize', 'complete'])
      await refuse2(
        await move(L1, { event: e, ...(e === 'cancel' ? { reason: 'x' } : {}) }),
        409,
        'WRONG_LEG_STATE',
      )
    // An approved exception can stand in for a missing pin.
    const ex = randomUUID()
    await q.query(
      `insert into exception_record(id,target_type,target,revision,action,requester,reason,state) values($1,'handover',$2,0,'missing_evidence',$3,$4,'approved')`,
      [ex, randomUUID(), ops.id, 'ex' + tag],
    )
    const L4 = await made1(wC, { offer: await offerOf(wC, 'accepted') })
    await move(L4, { event: 'authorize' })
    await move(L4, { event: 'depart', handover: hOther }, ops)
    const hExc = await draftOf(wC, { kind: 'internal', state: 'pending', exception: ex })
    assert.equal((await move(L4, { event: 'arrive', handover: hExc }, ops)).status, 200)
    // Stopping a leg: from planned or authorized, with a reason that is kept.
    const cancelled = await move(L2, { event: 'cancel', reason: 'Customer withdrew' })
    assert.equal(cancelled.status, 200)
    assert.equal((await g(cancelled)).state, 'cancelled')
    const why = (
      await q.query(`select reason,action from audit_event where target=$1 order by occurred desc`, [L2])
    ).rows[0]
    assert.deepEqual([why.action, why.reason], ['leg_transition', 'Customer withdrew'])
    const L5 = await made1(wB, { offer: await offerOf(wB, 'accepted') })
    await move(L5, { event: 'authorize' })
    assert.equal((await move(L5, { event: 'cancel', reason: 'Stopped' })).status, 200)
    assert.equal((await legOf(L5)).state, 'cancelled')
    // A returned vehicle cannot be moved further.
    const wR = await world('held', { coordinator: ops.id })
    const L6 = await made1(wR, { offer: await offerOf(wR, 'accepted') })
    await q.query(`update custody set state='returned',returned=now() where id=$1`, [wR.custody])
    await refuse2(await move(L6, { event: 'authorize' }), 409, 'CUSTODY_CLOSED')
    await refuse2(await plan(goodLeg(wR)), 409, 'CUSTODY_CLOSED')
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from task where id=any($1)', [L.tasks])
    await run(`delete from signature where handover in (select id from handover where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from tracking where vehicle=any($1)', [L.vehicles])
    await run('delete from location_authority where vehicle=any($1)', [L.vehicles])
    await run(`delete from attachment where target in (select id from handover where job in ${jobs})`, [
      L.vehicles,
    ])
    await run(`delete from leg where job in ${jobs}`, [L.vehicles])
    await run('delete from fee_offer where id=any($1)', [L.offers])
    await run(`delete from handover where job in ${jobs}`, [L.vehicles])
    await run('delete from exception_record where reason=$1', ['ex' + tag])
    await run('delete from asset where id=any($1)', [assets])
    await run(`delete from dispatch where job in ${jobs}`, [L.vehicles])
    await run('delete from team_member where staff in (select id from staff where actor=any($1))', [
      made,
    ])
    await run('delete from shift where staff in (select id from staff where actor=any($1))', [made])
    await run('delete from fleet_unit where plate like $1', ['pl%' + tag + 'n%'])
    await run('delete from team where name like $1', ['tm' + tag + '%'])
    await run('delete from appointment where request=any($1)', [L.requests])
    await run('delete from audit_event where target in (select id from request where vehicle=any($1))', [
      L.vehicles,
    ])
    await run('delete from triage where request in (select id from request where vehicle=any($1))', [
      L.vehicles,
    ])
    await run(
      'delete from request_item where request in (select id from request where vehicle=any($1))',
      [L.vehicles],
    )
    await run('delete from representative where id=any($1)', [L.reps])
    await run('delete from ownership where id=any($1)', [L.owns])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from quotation where id=any($1)', [L.quotes])
    await run('delete from qc_report where id=any($1)', [L.qcs])
    await run('delete from submission where id=any($1)', [L.subs])
    await run('delete from work_order where id=any($1)', [L.works])
    await run('delete from request_item where id=any($1)', [L.items])
    await run('delete from submission where id=any($1)', [L.subs])
    await run('delete from department where id=$1', [deptB])
    await run('delete from job where id=any($1)', [L.jobs])
    await run('delete from custody where id=any($1)', [L.custody])
    await run('delete from request where vehicle=any($1)', [L.vehicles])
    await run('delete from district where code like $1', ['dc' + tag + '%'])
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
    await run('delete from provider where id=any($1)', [providers])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
