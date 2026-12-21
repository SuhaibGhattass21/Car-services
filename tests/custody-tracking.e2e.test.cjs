require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('tracking: bind, report, read and end a position source', { timeout: 180000 }, async () => {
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
    const grants = (scope) => [
        ['get_tracking', scope],
        ['get_tracking_id', scope],
        ['get_tracking_id_positions', scope],
        ['post_tracking', scope],
        ['post_tracking_id_end', scope],
      ],
      ops = await account('staff', grants('organization')),
      fleet = await account('staff', grants('assigned')),
      device = await account('staff', [['post_tracking_id_positions', 'organization']]),
      device2 = await account('staff', [['post_tracking_id_positions', 'organization']]),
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

    const base = url.replace('/requests', '/tracking')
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
    const g = (r) => r.json()
    const DEV = 'dev-' + tag,
      OTHER = 'other-' + tag
    await q.query('update session_record set device=$1 where actor=$2', [DEV, device.p])
    await q.query('update session_record set device=$1 where actor=$2', [OTHER, device2.p])
    const wA = await world('held', { coordinator: ops.id }),
      wB = await world('held', { coordinator: fleet.id }),
      wC = await world('held', { coordinator: ops.id }),
      wD = await world('held', { coordinator: ops.id })
    const mkUnit = async () => {
      const id = randomUUID()
      await q.query(
        `insert into fleet_unit(id,plate,kind,capacity,team,odometer,status) values($1,$2,'van','2',null,100,'available')`,
        [id, 'pl' + id.slice(0, 8) + tag],
      )
      return id
    }
    const authOf = async (o) => {
      const id = randomUUID()
      await q.query(
        `insert into location_authority(id,vehicle,unit,device,authority,authorized_by,start_at,end_at) values($1,$2,$3,$4,'ops',$5,now() - interval '1 day',$6)`,
        [id, o.vehicle ?? null, o.unit ?? null, o.device ?? DEV, ops.id, o.end ?? null],
      )
      return id
    }
    const uA = await mkUnit(),
      uB = await mkUnit(),
      uC = await mkUnit()
    const aA = await authOf({ vehicle: wA.vehicle }),
      aB = await authOf({ vehicle: wB.vehicle }),
      aUA = await authOf({ unit: uA }),
      aUB = await authOf({ unit: uB }),
      aUC = await authOf({ unit: uC }),
      aOther = await authOf({ vehicle: wC.vehicle, device: OTHER }),
      aEnded = await authOf({ vehicle: wD.vehicle, end: new Date(Date.now() - 60000) })
    const bind = (b, u = ops, o = {}) => send('', b, u, o)
    const veh = (w, auth, o = {}) => ({
      job: w.id,
      vehicle: w.vehicle,
      device: DEV,
      authority: auth,
      ...o,
    })
    const tOf = async (id) => (await q.query('select * from tracking where id=$1', [id])).rows[0]
    // Binding a source: input, grants, references.
    assert.equal((await bind(veh(wA, aA), null)).status, 401)
    for (const b of [
      null,
      [],
      {},
      { ...veh(wA, aA), unit: uA },
      { vehicle: wA.vehicle, device: DEV, authority: aA },
      { device: DEV, authority: aA },
      { unit: uA, authority: aUA },
      { unit: uA, device: ' ', authority: aUA },
      { unit: 'x', device: DEV, authority: aUA },
      { unit: uA, device: DEV, authority: 'x' },
      { ...veh(wA, aA), extra: 1 },
    ])
      assert.equal((await bind(b)).status, 400, JSON.stringify(b))
    assert.equal((await bind(veh(wA, aA), ops, { nokey: true })).status, 400)
    for (const u of [nobody, owner]) assert.equal((await bind(veh(wA, aA), u)).status, 403)
    const unitBody = (unit, auth, o = {}) => ({ unit, device: DEV, authority: auth, ...o })
    await refuse2(await bind(unitBody(uA, aUA), fleet), 404, 'NOT_FOUND')
    await refuse2(await bind(veh(wA, aA, { job: randomUUID() })), 404, 'NOT_FOUND')
    await refuse2(await bind(veh(wA, aA, { vehicle: randomUUID() })), 404, 'NOT_FOUND')
    await refuse2(await bind(unitBody(randomUUID(), aUA)), 404, 'NOT_FOUND')
    await refuse2(await bind(veh(wA, randomUUID())), 404, 'NOT_FOUND')
    // The authority must approve this device for this subject, and still be live.
    await refuse2(await bind(veh(wA, aA, { device: OTHER })), 422, 'INVALID_AUTHORITY')
    await refuse2(await bind(veh(wA, aUA)), 422, 'INVALID_AUTHORITY')
    await refuse2(await bind(unitBody(uA, aA)), 422, 'INVALID_AUTHORITY')
    await refuse2(await bind(unitBody(uB, aUA)), 422, 'INVALID_AUTHORITY')
    await refuse2(await bind(veh(wD, aEnded)), 422, 'INVALID_AUTHORITY')
    // The vehicle must be the one on an open job.
    await refuse2(await bind(veh(wA, aB, { vehicle: wB.vehicle })), 422, 'INVALID_ASSOCIATION')
    await q.query(`update job set state='closed' where id=$1`, [wD.id])
    const aD2 = await authOf({ vehicle: wD.vehicle })
    await refuse2(await bind(veh(wD, aD2)), 422, 'INVALID_ASSOCIATION')
    assert.equal(
      (
        await q.query('select count(*)::int n from tracking where authority=any($1)', [
          [aA, aD2, aEnded],
        ])
      ).rows[0].n,
      0,
    )
    // A vehicle on a job.
    const key = randomUUID()
    const b1 = await bind(veh(wA, aA), ops, { key })
    assert.equal(b1.status, 200, JSON.stringify(await b1.clone().json()))
    assert.equal(b1.headers.get('etag'), '"1"')
    const tA = await g(b1)
    assert.deepEqual([tA.version, tA.state, tA.related], [1, 'active', [wA.vehicle, aA]])
    const rowA = await tOf(tA.id)
    assert.deepEqual(
      [rowA.job, rowA.vehicle, rowA.unit, rowA.device, rowA.authority, rowA.state, rowA.ends],
      [wA.id, wA.vehicle, null, DEV, aA, 'active', null],
    )
    assert.deepEqual(await g(await bind(veh(wA, aA), ops, { key })), tA)
    await refuse2(await bind(veh(wA, aA, { device: OTHER }), ops, { key }), 409, 'IDEMPOTENCY_CONFLICT')
    await refuse2(await bind(veh(wA, aA)), 409, 'TRACKING_EXISTS')
    // A unit, with and without a job; a narrow scope works through a job it reaches.
    const tUA = (await g(await bind(unitBody(uA, aUA)))).id
    const tUB = (await g(await bind(unitBody(uB, aUB, { job: wA.id })))).id
    assert.equal((await tOf(tUB)).job, wA.id)
    const tB = (await g(await bind(veh(wB, aB), fleet))).id
    await refuse2(await bind(veh(wA, aOther)), 422, 'INVALID_AUTHORITY')
    // Reading.
    const one = await get(`/${tA.id}`, ops)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    const ob = await g(one)
    assert.deepEqual(
      [ob.job, ob.vehicle, ob.device, ob.authority, ob.state, 'unit' in ob, 'ends' in ob],
      [wA.id, wA.vehicle, DEV, aA, 'active', false, false],
    )
    assert.ok(Number.isFinite(Date.parse(ob.starts)))
    assert.equal((await get(`/${tA.id}`)).status, 401)
    assert.equal((await get('/nope', ops)).status, 400)
    for (const u of [nobody, owner, device]) assert.equal((await get(`/${tA.id}`, u)).status, 403)
    await refuse2(await get(`/${randomUUID()}`, ops), 404, 'NOT_FOUND')
    const ids = async (qs, u = ops) => (await g(await get(qs, u))).items.map((i) => i.id)
    assert.deepEqual(await ids(`?authority=${aA}`), [tA.id])
    assert.deepEqual(await ids(`?vehicle=${wA.vehicle}`), [tA.id])
    assert.deepEqual(await ids(`?unit=${uA}`), [tUA])
    assert.deepEqual(await ids(`?job=${wA.id}`), [tA.id, tUB])
    assert.deepEqual(await ids(`?job=${wA.id}&state=ended`), [])
    for (const qs of ['?state=x', '?job=x', '?foo=1', '?limit=0'])
      assert.equal((await get(qs, ops)).status, 400, qs)
    assert.equal((await get('', nobody)).status, 403)
    const pg = await g(await get(`?job=${wA.id}&limit=1`, ops))
    assert.deepEqual(
      pg.items.map((i) => i.id),
      [tA.id],
    )
    assert.deepEqual(await ids(`?job=${wA.id}&limit=1&cursor=${encodeURIComponent(pg.next_cursor)}`), [
      tUB,
    ])
    assert.equal(
      (await get(`?job=${wB.id}&limit=1&cursor=${encodeURIComponent(pg.next_cursor)}`, ops)).status,
      400,
    )
    // A narrow scope sees only trackings of jobs it reaches.
    assert.deepEqual(await ids(`?authority=${aB}`, fleet), [tB])
    assert.deepEqual(await ids(`?authority=${aA}`, fleet), [])
    assert.equal((await get(`/${tB}`, fleet)).status, 200)
    await refuse2(await get(`/${tA.id}`, fleet), 404, 'NOT_FOUND')
    await refuse2(await get(`/${tUA}`, fleet), 404, 'NOT_FOUND')
    // Readings from the bound device.
    const post = (id, b, u = device, o = {}) => send(`/${id}/positions`, b, u, o)
    const pt = (k, o = {}) => ({
      event_key: 'ev' + k,
      captured: new Date(Date.now() + k * 1000).toISOString(),
      lat: 31.2 + k / 1000,
      lon: 29.9,
      ...o,
    })
    assert.equal((await post(tA.id, { points: [pt(1)] }, null)).status, 401)
    for (const b of [
      null,
      {},
      { points: [] },
      { points: 'x' },
      { points: [pt(1)], extra: 1 },
      { points: [{ ...pt(1), extra: 1 }] },
      { points: [pt(1, { lat: 91 })] },
      { points: [pt(1, { lon: -181 })] },
      { points: [pt(1, { captured: 'now' })] },
      { points: [pt(1, { event_key: '' })] },
      { points: [pt(1, { accuracy_m: -1 })] },
      { points: [pt(1, { lat: '31' })] },
      { points: Array.from({ length: 501 }, (_, k) => pt(k)) },
    ])
      assert.equal((await post(tA.id, b)).status, 400, JSON.stringify(b).slice(0, 80))
    assert.equal((await post('nope', { points: [pt(1)] })).status, 400)
    assert.equal((await post(tA.id, { points: [pt(1)] }, device, { nokey: true })).status, 400)
    for (const u of [nobody, owner])
      assert.equal((await post(tA.id, { points: [pt(1)] }, u)).status, 403)
    await refuse2(await post(randomUUID(), { points: [pt(1)] }), 404, 'NOT_FOUND')
    await refuse2(await post(tA.id, { points: [pt(1)] }, device2), 403, 'DEVICE_NOT_BOUND')
    await refuse2(await post(tA.id, { points: [pt(1)] }, ops), 403, 'ROLE_DENIED')
    const before = new Date(
      Date.parse(rowA.starts instanceof Date ? rowA.starts.toISOString() : rowA.starts) - 3600000,
    ).toISOString()
    await refuse2(await post(tA.id, { points: [pt(1, { captured: before })] }), 422, 'INVALID_POINT')
    await refuse2(
      await post(tA.id, {
        points: [pt(1), pt(2, { captured: new Date(Date.now() + 600000).toISOString() })],
      }),
      422,
      'INVALID_POINT',
    )
    const count = async (id) =>
      (await q.query('select count(*)::int n from position where tracking=$1', [id])).rows[0].n
    assert.equal(await count(tA.id), 0)
    const pk = randomUUID()
    const batch1 = { points: [pt(1, { accuracy_m: 4.5 }), pt(2), pt(3)] }
    const p1 = await post(tA.id, batch1, device, { key: pk })
    assert.equal(p1.status, 200, JSON.stringify(await p1.clone().json()))
    const pr = await g(p1)
    assert.deepEqual([pr.id, pr.version, pr.state], [tA.id, 1, 'active'])
    assert.equal(await count(tA.id), 3)
    const pos = (
      await q.query('select * from position where tracking=$1 and event_key=$2', [tA.id, 'ev1'])
    ).rows[0]
    assert.deepEqual(
      [Number(pos.lat), Number(pos.lon), Number(pos.accuracy_m), pos.source],
      [31.201, 29.9, 4.5, 'device'],
    )
    assert.deepEqual(await g(await post(tA.id, batch1, device, { key: pk })), pr)
    await refuse2(
      await post(tA.id, { points: [pt(9)] }, device, { key: pk }),
      409,
      'IDEMPOTENCY_CONFLICT',
    )
    // A reading already seen is not stored twice, even when sent again under a new key.
    assert.equal((await post(tA.id, { points: [pt(3), pt(4)] })).status, 200)
    assert.equal(await count(tA.id), 4)
    // A fresh reading brings an interrupted source back.
    await q.query(`update tracking set state='interrupted' where id=$1`, [tA.id])
    const back = await g(await post(tA.id, { points: [pt(5)] }))
    assert.deepEqual([back.state, back.version], ['active', 2])
    assert.equal((await tOf(tA.id)).state, 'active')
    // Reading the trail.
    const W = `?from=${encodeURIComponent(new Date(Date.now() - 600000).toISOString())}&until=${encodeURIComponent(new Date(Date.now() + 600000).toISOString())}`
    const win = (o = {}) => W + (o.more ?? '')
    const trail = await get(`/${tA.id}/positions${win()}`, ops)
    assert.equal(trail.status, 200)
    const tb = await g(trail)
    assert.deepEqual(
      tb.items.map((i) => i.lat),
      [31.201, 31.202, 31.203, 31.204, 31.205],
    )
    assert.deepEqual(Object.keys(tb.items[0]).sort(), ['accuracy_m', 'captured', 'id', 'lat', 'lon'])
    assert.equal(tb.items[0].accuracy_m, 4.5)
    assert.ok(!('accuracy_m' in tb.items[1]))
    const slice = await g(
      await get(
        `/${tA.id}/positions?from=${encodeURIComponent(tb.items[1].captured)}&until=${encodeURIComponent(tb.items[2].captured)}`,
        ops,
      ),
    )
    assert.deepEqual(
      slice.items.map((i) => i.id),
      [tb.items[1].id, tb.items[2].id],
    )
    const s1 = await g(await get(`/${tA.id}/positions${win({ more: '&limit=2' })}`, ops))
    assert.equal(s1.items.length, 2)
    const s2 = await g(
      await get(
        `/${tA.id}/positions${win({ more: `&limit=2&cursor=${encodeURIComponent(s1.next_cursor)}` })}`,
        ops,
      ),
    )
    assert.deepEqual(
      s2.items.map((i) => i.id),
      tb.items.slice(2, 4).map((i) => i.id),
    )
    for (const qs of [
      '',
      '?from=x&until=x',
      `?from=${encodeURIComponent(new Date(Date.now() + 1000).toISOString())}&until=${encodeURIComponent(new Date().toISOString())}`,
      `?from=${encodeURIComponent('2020-01-01T00:00:00Z')}&until=${encodeURIComponent('2021-01-01T00:00:00Z')}`,
      win({ more: '&foo=1' }),
    ])
      assert.equal((await get(`/${tA.id}/positions${qs}`, ops)).status, 400, qs)
    assert.equal((await get(`/${tA.id}/positions${win()}`)).status, 401)
    for (const u of [nobody, owner, device])
      assert.equal((await get(`/${tA.id}/positions${win()}`, u)).status, 403)
    await refuse2(await get(`/${randomUUID()}/positions${win()}`, ops), 404, 'NOT_FOUND')
    await refuse2(await get(`/${tA.id}/positions${win()}`, fleet), 404, 'NOT_FOUND')
    assert.equal((await get(`/${tB}/positions${win()}`, fleet)).status, 200)
    // Ending a source.
    const end = (id, b, u = ops, o = {}) => send(`/${id}/end`, b, u, { match: o.match ?? 2, ...o })
    for (const b of [null, {}, { reason: ' ' }, { reason: 'x', extra: 1 }])
      assert.equal((await end(tA.id, b)).status, 400, JSON.stringify(b))
    assert.equal((await end(tA.id, { reason: 'x' }, null)).status, 401)
    assert.equal((await send(`/${tA.id}/end`, { reason: 'x' }, ops)).status, 400)
    for (const u of [nobody, owner, device])
      assert.equal((await end(tA.id, { reason: 'x' }, u)).status, 403)
    await refuse2(await end(randomUUID(), { reason: 'x' }), 404, 'NOT_FOUND')
    await refuse2(await end(tA.id, { reason: 'x' }, fleet), 404, 'NOT_FOUND')
    await refuse2(await end(tA.id, { reason: 'x' }, ops, { match: 9 }), 412, 'STALE_VERSION')
    const ek = randomUUID()
    const ended = await end(tA.id, { reason: 'Job finished' }, ops, { key: ek })
    assert.equal(ended.status, 200, JSON.stringify(await ended.clone().json()))
    const er = await g(ended)
    assert.deepEqual([er.version, er.state], [3, 'ended'])
    assert.deepEqual(await g(await end(tA.id, { reason: 'Job finished' }, ops, { key: ek })), er)
    const endRow = await tOf(tA.id)
    assert.deepEqual([endRow.state, endRow.ends !== null], ['ended', true])
    const why = (
      await q.query(`select reason from audit_event where target=$1 and action='tracking_end'`, [tA.id])
    ).rows[0]
    assert.equal(why.reason, 'Job finished')
    await refuse2(await end(tA.id, { reason: 'again' }, ops, { match: 3 }), 409, 'TRACKING_ENDED')
    // An ended source takes no more readings, and its history stays readable.
    await refuse2(await post(tA.id, { points: [pt(6)] }), 409, 'TRACKING_ENDED')
    assert.equal(await count(tA.id), 5)
    assert.equal((await get(`/${tA.id}/positions${win()}`, ops)).status, 200)
    // The authority ending stops the feed too.
    await q.query(`update location_authority set end_at=now() - interval '1 second' where id=$1`, [aUC])
    await q.query(
      `insert into tracking(id,unit,device,authority,starts,state) values($1,$2,$3,$4,now() - interval '1 hour','active')`,
      [randomUUID(), uC, DEV, aUC],
    )
    const tUC = (await q.query('select id from tracking where authority=$1', [aUC])).rows[0].id
    await refuse2(await post(tUC, { points: [pt(1)] }), 409, 'AUTHORITY_ENDED')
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
    await run(
      `delete from position where tracking in (select id from tracking where authority in (select id from location_authority where device like $1))`,
      ['%-' + tag],
    )
    await run(
      `delete from tracking where authority in (select id from location_authority where device like $1)`,
      ['%-' + tag],
    )
    await run('delete from location_authority where device like $1', ['%-' + tag])
    await run('delete from fleet_unit where plate like $1', ['pl%' + tag])
    await run('delete from tracking where vehicle=any($1)', [L.vehicles])
    await run('delete from location_authority where vehicle=any($1)', [L.vehicles])
    await run(`delete from attachment where target in (select id from handover where job in ${jobs})`, [
      L.vehicles,
    ])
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
