require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('compatibilities: the supplier and vehicle make index', { timeout: 180000 }, async () => {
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
    const proc = await account('staff', [
        ['get_compatibilities', 'organization'],
        ['get_compatibilities_id', 'organization'],
        ['post_compatibilities', 'organization'],
      ]),
      reader = await account('staff', [
        ['get_compatibilities', 'department'],
        ['get_compatibilities_id', 'department'],
      ]),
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

    const base = url.replace('/requests', '/compatibilities')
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
    const provider = async (kind, active = true) => {
      const id = randomUUID()
      providers.push(id)
      await q.query(
        `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,$2,$3,false,'+201000000005','addr','[]','[]',$4)`,
        [id, 'pv' + tag, kind, active],
      )
      return id
    }
    const sup1 = await provider('supplier'),
      sup2 = await provider('supplier'),
      shop = await provider('workshop'),
      gone = await provider('supplier', false)
    const make2 = await lookup('make'),
      model2 = await lookup('model', make2),
      category2 = await lookup('category')
    const off = await lookup('make')
    await q.query('update lookup set active=false where id=$1', [off])
    const cmp = (o = {}) => ({ provider: sup1, make, ...o })
    const cRow = async (id) => (await q.query('select * from compatibility where id=$1', [id])).rows[0]
    assert.equal((await send('', cmp(), null)).status, 401)
    for (const bad of [
      [],
      { provider: sup1 },
      { make },
      { ...cmp(), extra: 1 },
      cmp({ provider: 'x' }),
      cmp({ make: 5 }),
      cmp({ model: 'x' }),
      cmp({ category: 'x' }),
      cmp({ specification: ' ' }),
      cmp({ specification: 5 }),
    ])
      assert.equal((await send('', bad, proc)).status, 400, JSON.stringify(bad))
    assert.equal((await send('', null, proc)).status, 400)
    assert.equal((await send('', cmp(), proc, { nokey: true })).status, 400)
    for (const u of [nobody, owner]) assert.equal((await send('', cmp(), u)).status, 403)
    for (const p of [shop, gone, randomUUID()])
      await refuse2(await send('', cmp({ provider: p }), proc), 422, 'INVALID_PROVIDER')
    for (const b of [
      cmp({ make: category }),
      cmp({ make: randomUUID() }),
      cmp({ make: off }),
      cmp({ model: model2 }),
      cmp({ model: make }),
      cmp({ category: make }),
      cmp({ category: randomUUID() }),
    ])
      await refuse2(await send('', b, proc), 422, 'INVALID_LOOKUP')
    assert.equal(
      (await q.query('select count(*)::int n from compatibility where provider=any($1)', [[sup1, sup2]]))
        .rows[0].n,
      0,
    )
    // Recording entries.
    const key = randomUUID()
    const c1 = await send('', cmp({ model, category, specification: 'OEM only' }), proc, { key })
    assert.equal(c1.status, 200, JSON.stringify(await c1.clone().json()))
    assert.equal(c1.headers.get('etag'), '"1"')
    const r1 = await g(c1)
    assert.deepEqual([r1.version, r1.state, r1.related], [1, 'recorded', [sup1]])
    assert.deepEqual(
      await g(await send('', cmp({ model, category, specification: 'OEM only' }), proc, { key })),
      r1,
    )
    await refuse2(await send('', cmp({ model }), proc, { key }), 409, 'IDEMPOTENCY_CONFLICT')
    const stored = await cRow(r1.id)
    assert.deepEqual(
      [stored.provider, stored.make, stored.model, stored.category, stored.specification],
      [sup1, make, model, category, 'OEM only'],
    )
    await refuse2(
      await send('', cmp({ model, category, specification: 'OEM only' }), proc),
      409,
      'DUPLICATE',
    )
    const idA = (await g(await send('', cmp(), proc))).id
    await refuse2(await send('', cmp(), proc), 409, 'DUPLICATE')
    const idB = (await g(await send('', cmp({ model }), proc))).id
    const idC = (await g(await send('', cmp({ model, category, specification: 'Aftermarket' }), proc)))
      .id
    const idD = (
      await g(await send('', { provider: sup2, make: make2, model: model2, category: category2 }, proc))
    ).id
    // Reading.
    const one = await get(`/${r1.id}`, proc)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    const ob = await g(one)
    assert.deepEqual(
      [ob.provider, ob.make, ob.model, ob.category, ob.specification],
      [sup1, make, model, category, 'OEM only'],
    )
    const plain = await g(await get(`/${idA}`, proc))
    assert.deepEqual(Object.keys(plain).sort(), [
      'created_at',
      'id',
      'make',
      'provider',
      'updated_at',
      'version',
    ])
    assert.equal((await get(`/${r1.id}`)).status, 401)
    assert.equal((await get('/nope', proc)).status, 400)
    for (const u of [nobody, owner]) assert.equal((await get(`/${r1.id}`, u)).status, 403)
    await refuse2(await get(`/${randomUUID()}`, proc), 404, 'NOT_FOUND')
    assert.equal((await get(`/${r1.id}`, reader)).status, 200)
    const ids = async (qs, u = proc) => (await g(await get(qs, u))).items.map((i) => i.id)
    assert.deepEqual(await ids(`?provider=${sup1}`), [r1.id, idA, idB, idC])
    assert.deepEqual(await ids(`?provider=${sup2}`), [idD])
    assert.deepEqual(await ids(`?provider=${sup1}&model=${model}`), [r1.id, idB, idC])
    assert.deepEqual(await ids(`?provider=${sup1}&category=${category}`), [r1.id, idC])
    assert.deepEqual(await ids(`?make=${make2}`), [idD])
    assert.deepEqual(await ids(`?provider=${sup1}&make=${make2}`), [])
    assert.deepEqual(await ids(`?provider=${sup1}`, reader), [r1.id, idA, idB, idC])
    for (const qs of ['?provider=x', '?make=x', '?foo=1', '?limit=0', '?limit=101'])
      assert.equal((await get(qs, proc)).status, 400, qs)
    assert.equal((await get('')).status, 401)
    for (const u of [nobody, owner]) assert.equal((await get('', u)).status, 403)
    const pg = await g(await get(`?provider=${sup1}&limit=3`, proc))
    assert.deepEqual(
      pg.items.map((i) => i.id),
      [r1.id, idA, idB],
    )
    const pg2 = await g(
      await get(`?provider=${sup1}&limit=3&cursor=${encodeURIComponent(pg.next_cursor)}`, proc),
    )
    assert.deepEqual(
      pg2.items.map((i) => i.id),
      [idC],
    )
    assert.equal(pg2.next_cursor, undefined)
    assert.equal(
      (await get(`?provider=${sup2}&limit=3&cursor=${encodeURIComponent(pg.next_cursor)}`, proc)).status,
      400,
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from compatibility where provider=any($1)', [providers])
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
