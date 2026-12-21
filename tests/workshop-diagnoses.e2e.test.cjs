require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('diagnoses: write, review and decide findings', { timeout: 180000 }, async () => {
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
    const all = (scope, extra = []) => [
        ['get_diagnoses', scope],
        ['get_diagnoses_id', scope],
        ...extra.map((o) => [o, scope]),
      ],
      tech = await account('staff', [
        ...all('assigned', [
          'get_diagnoses_id_cost',
          'post_diagnoses',
          'post_diagnoses_id_submit',
          'post_diagnoses_id_revise',
          'post_diagnoses_id_decide',
        ]),
      ]),
      tech2 = await account('staff', [
        ...all('assigned', ['post_diagnoses_id_submit', 'post_diagnoses_id_revise']),
      ]),
      tech3 = await account('staff', [
        ...all('assigned', [
          'get_diagnoses_id_cost',
          'get_diagnoses_id_technical_review',
          'post_diagnoses_id_submit',
          'post_diagnoses_id_revise',
          'post_diagnoses_id_decide',
        ]),
      ]),
      sup = await account('staff', [
        ...all('organization', [
          'get_diagnoses_id_technical_review',
          'post_diagnoses',
          'post_diagnoses_id_submit',
          'post_diagnoses_id_decide',
        ]),
      ]),
      finance = await account('staff', [['get_diagnoses_id_cost', 'organization']]),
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

    const base = url.replace('/requests', '/diagnoses')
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
    const diagTpl = randomUUID(),
      flowTpl = L.templates[0]
    L.templates.push(diagTpl)
    await q.query(
      `insert into template(id,kind,code,revision,rules,state) values($1,'diagnosis',$2,1,'{}','published')`,
      [diagTpl, 'td' + tag],
    )
    const provider = async (kind, active = true) => {
      const id = randomUUID()
      providers.push(id)
      await q.query(
        `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,$2,$3,false,'+201000000005','addr','[]','[]',$4)`,
        [id, 'pv' + tag, kind, active],
      )
      return id
    }
    const jA = await job({ coordinator: tech.id }),
      jB = await job({ coordinator: sup.id })
    const wA = await work(jA, 'pending'),
      wA2 = await work(jA, 'authorized'),
      wB = await work(jB, 'pending'),
      wDone = await work(jA, 'completed')
    const dispatchId = randomUUID()
    await q.query(
      `insert into dispatch(id,job,team,district,engineer,technician,origin,readiness,assigned,state)
 values($1,$2,$3,$4,null,$5,'Depot','{}',now(),'accepted')`,
      [dispatchId, jA.id, team, dist, tech2.id],
    )
    const form = async (work, template = diagTpl) => {
      const id = randomUUID()
      L.subs.push(id)
      await q.query(`insert into submission(id,template,work,captured) values($1,$2,$3,now())`, [
        id,
        template,
        work,
      ])
      return id
    }
    const body = async (w, o = {}) => ({
      work: w,
      form: 'form' in o ? undefined : await form(w),
      symptoms: 'Noise from the engine',
      findings: 'Worn belt',
      components: ['belt', 'tensioner'],
      proposed: 'Replace the belt',
      labor: 45000,
      severity: 'medium',
      eta: new Date(Date.now() + 86400000).toISOString(),
      ...o,
    })
    const make1 = async (w, u = tech, o = {}) => {
      const r = await send('', await body(w, o), u)
      assert.equal(r.status, 200, JSON.stringify(await r.clone().json()))
      return g(r)
    }
    const dRow = async (id) => (await q.query('select * from diagnosis where id=$1', [id])).rows[0]
    const act = async (id, verb, b, u, o = {}) =>
      send(`/${id}/${verb}`, b, u, { match: o.match ?? (await dRow(id)).version, ...o })
    // Writing: input, grants and references.
    assert.equal((await send('', await body(wA), null)).status, 401)
    for (const bad of [
      null,
      [],
      { extra: 1 },
      { components: ['a', 'a'] },
      { components: 'belt' },
      { components: [''] },
      { labor: -1 },
      { labor: 1.5 },
      { labor: '5' },
      { eta: 'soon' },
      { symptoms: ' ' },
      { work: 'x' },
      { form: undefined },
      { workshop: 'x' },
      { notes: ' ' },
    ])
      assert.equal(
        (
          await send(
            '',
            bad === null || Array.isArray(bad) ? bad : { ...(await body(wA)), ...bad },
            tech,
          )
        ).status,
        400,
        JSON.stringify(bad),
      )
    assert.equal((await send('', await body(wA), tech, { nokey: true })).status, 400)
    for (const u of [nobody, owner, finance])
      assert.equal((await send('', await body(wA), u)).status, 403)
    await refuse2(
      await send('', await body(randomUUID(), { form: randomUUID() }), tech),
      404,
      'NOT_FOUND',
    )
    await refuse2(await send('', await body(wB), tech), 404, 'NOT_FOUND')
    await refuse2(await send('', await body(wDone), tech), 409, 'WORK_CLOSED')
    await refuse2(await send('', await body(wA, { form: randomUUID() }), tech), 422, 'INVALID_FORM')
    await refuse2(await send('', await body(wA, { form: await form(wB) }), tech), 422, 'INVALID_FORM')
    await refuse2(
      await send('', await body(wA, { form: await form(wA, flowTpl) }), tech),
      422,
      'INVALID_FORM',
    )
    for (const w of [await provider('supplier'), await provider('workshop', false), randomUUID()])
      await refuse2(await send('', await body(wA, { workshop: w }), tech), 422, 'INVALID_WORKSHOP')
    await refuse2(
      await send('', await body(wA, { eta: new Date(Date.now() - 3600000).toISOString() }), tech),
      422,
      'INVALID_ETA',
    )
    assert.equal(
      (await q.query('select count(*)::int n from diagnosis where work=$1', [wA])).rows[0].n,
      0,
    )
    // A draft diagnosis.
    const shop = await provider('workshop')
    const key = randomUUID()
    const payload = await body(wA, { workshop: shop, notes: 'Check twice' })
    const c1 = await send('', payload, tech, { key })
    assert.equal(c1.status, 200, JSON.stringify(await c1.clone().json()))
    assert.equal(c1.headers.get('etag'), '"1"')
    const d1 = await g(c1)
    assert.deepEqual([d1.version, d1.state, d1.related], [1, 'draft', [wA]])
    assert.deepEqual(await g(await send('', payload, tech, { key })), d1)
    await refuse2(await send('', { ...payload, labor: 1 }, tech, { key }), 409, 'IDEMPOTENCY_CONFLICT')
    const row1 = await dRow(d1.id)
    assert.deepEqual(
      [
        row1.work,
        row1.workshop,
        row1.author,
        row1.form,
        Number(row1.labor),
        row1.components,
        row1.state,
      ],
      [wA, shop, tech.id, payload.form, 45000, ['belt', 'tensioner'], 'draft'],
    )
    await refuse2(await send('', await body(wA), tech), 409, 'DIAGNOSIS_OPEN')
    await refuse2(await send('', await body(wA2, { form: payload.form }), tech), 422, 'INVALID_FORM')
    // Reading: the record shows no labor, and the cost is read apart.
    const one = await get(`/${d1.id}`, tech)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    const rb = await g(one)
    assert.deepEqual(Object.keys(rb).sort(), [
      'author',
      'components',
      'created_at',
      'eta',
      'findings',
      'form',
      'id',
      'notes',
      'proposed',
      'severity',
      'state',
      'symptoms',
      'updated_at',
      'version',
      'work',
      'workshop',
    ])
    assert.deepEqual(
      [rb.author, rb.components, rb.notes],
      [tech.id, ['belt', 'tensioner'], 'Check twice'],
    )
    assert.equal(Date.parse(rb.eta), Date.parse(payload.eta))
    assert.equal((await get(`/${d1.id}`)).status, 401)
    assert.equal((await get('/nope', tech)).status, 400)
    for (const u of [nobody, owner, finance]) assert.equal((await get(`/${d1.id}`, u)).status, 403)
    await refuse2(await get(`/${randomUUID()}`, tech), 404, 'NOT_FOUND')
    await refuse2(await get(`/${d1.id}`, tech3), 404, 'NOT_FOUND')
    assert.equal((await get(`/${d1.id}`, tech2)).status, 200)
    assert.deepEqual(await g(await get(`/${d1.id}/cost`, tech)), { id: d1.id, labor: 45000 })
    assert.deepEqual(await g(await get(`/${d1.id}/cost`, finance)), { id: d1.id, labor: 45000 })
    for (const u of [nobody, owner]) assert.equal((await get(`/${d1.id}/cost`, u)).status, 403)
    await refuse2(await get(`/${d1.id}/cost`, tech3), 404, 'NOT_FOUND')
    await refuse2(await get(`/${randomUUID()}/cost`, finance), 404, 'NOT_FOUND')
    const ids = async (qs, u = sup) => (await g(await get(qs, u))).items.map((i) => i.id)
    const dB = (await make1(wB, sup)).id
    assert.deepEqual(await ids(`?work=${wA}`), [d1.id])
    assert.deepEqual(await ids(`?author=${tech.id}`), [d1.id])
    assert.deepEqual(await ids(`?workshop=${shop}`), [d1.id])
    assert.deepEqual(await ids(`?form=${payload.form}`), [d1.id])
    assert.deepEqual(await ids(`?work=${wA}&state=submitted`), [])
    assert.deepEqual(await ids(`?state=draft&author=${sup.id}`), [dB])
    assert.deepEqual(await ids(`?work=${wA}`, tech), [d1.id])
    assert.deepEqual(await ids(`?work=${wB}`, tech), [])
    for (const qs of ['?state=x', '?work=x', '?foo=1', '?limit=0'])
      assert.equal((await get(qs, sup)).status, 400, qs)
    for (const u of [nobody, owner]) assert.equal((await get('', u)).status, 403)
    // Submitting freezes the findings for review.
    await refuse2(await get(`/${d1.id}/technical-review`, sup), 409, 'NOT_SUBMITTED')
    assert.equal((await act(d1.id, 'submit', { x: 1 }, tech)).status, 400)
    assert.equal((await send(`/${d1.id}/submit`, undefined, tech)).status, 400)
    assert.equal((await act(d1.id, 'submit', undefined, null)).status, 401)
    for (const u of [nobody, owner]) assert.equal((await act(d1.id, 'submit', undefined, u)).status, 403)
    await refuse2(await act(d1.id, 'submit', undefined, tech3), 404, 'NOT_FOUND')
    await refuse2(await act(d1.id, 'submit', undefined, tech2), 403, 'NOT_AUTHOR')
    await refuse2(await act(d1.id, 'submit', undefined, tech, { match: 9 }), 412, 'STALE_VERSION')
    await refuse2(await act(randomUUID(), 'submit', undefined, tech, { match: 1 }), 404, 'NOT_FOUND')
    const sk = randomUUID()
    const s1 = await act(d1.id, 'submit', undefined, tech, { key: sk, match: 1 })
    assert.equal(s1.status, 200, JSON.stringify(await s1.clone().json()))
    const sr = await g(s1)
    assert.deepEqual([sr.version, sr.state], [2, 'submitted'])
    assert.deepEqual(await g(await act(d1.id, 'submit', undefined, tech, { key: sk, match: 1 })), sr)
    await refuse2(await act(d1.id, 'submit', undefined, tech), 409, 'NOT_DRAFT')
    // The supervisor's review leaves out the labor.
    const rv = await get(`/${d1.id}/technical-review`, sup)
    assert.equal(rv.status, 200)
    assert.deepEqual(await g(rv), {
      id: d1.id,
      work: wA,
      findings: 'Worn belt',
      components: ['belt', 'tensioner'],
      proposed: 'Replace the belt',
      severity: 'medium',
      state: 'submitted',
    })
    for (const u of [nobody, owner, finance, tech])
      assert.equal((await get(`/${d1.id}/technical-review`, u)).status, 403)
    await refuse2(await get(`/${d1.id}/technical-review`, tech3), 404, 'NOT_FOUND')
    // Deciding: supervisor only, never the author.
    for (const b of [
      null,
      {},
      { decision: 'approve' },
      { decision: 'return' },
      { decision: 'reassign', reason: ' ' },
      { decision: 'validate', extra: 1 },
    ])
      assert.equal((await act(d1.id, 'decide', b, sup)).status, 400, JSON.stringify(b))
    for (const u of [nobody, owner, finance])
      assert.equal((await act(d1.id, 'decide', { decision: 'validate' }, u)).status, 403)
    await refuse2(
      await act(d1.id, 'decide', { decision: 'validate' }, tech),
      403,
      'AUTHOR_CANNOT_DECIDE',
    )
    await refuse2(await act(d1.id, 'decide', { decision: 'validate' }, tech3), 404, 'NOT_FOUND')
    await refuse2(
      await act(d1.id, 'decide', { decision: 'validate' }, sup, { match: 9 }),
      412,
      'STALE_VERSION',
    )
    await refuse2(await act(dB, 'decide', { decision: 'validate' }, sup), 403, 'AUTHOR_CANNOT_DECIDE')
    const ret = await act(d1.id, 'decide', { decision: 'return', reason: 'Add the torque values' }, sup)
    assert.equal(ret.status, 200, JSON.stringify(await ret.clone().json()))
    const retBody = await g(ret)
    assert.deepEqual([retBody.state, retBody.version], ['returned', 3])
    const why = (
      await q.query(
        `select reason,after_data from audit_event where target=$1 and action='diagnosis_decide'`,
        [d1.id],
      )
    ).rows[0]
    assert.deepEqual([why.reason, why.after_data.decision], ['Add the torque values', 'return'])
    await refuse2(await act(d1.id, 'decide', { decision: 'validate' }, sup), 409, 'NOT_SUBMITTED')
    // Revising keeps the returned version in the audit trail.
    const rev = async (b, u = tech, o = {}) =>
      act(
        d1.id,
        'revise',
        {
          findings: 'Worn belt, tensioner at 40Nm',
          proposed: 'Replace belt and tensioner',
          labor: 60000,
          reason: 'Added torque values',
          ...b,
        },
        u,
        o,
      )
    const formB = await form(wA)
    assert.equal((await rev({ form: formB }, null)).status, 401)
    for (const b of [
      { form: undefined },
      { form: 'x' },
      { findings: ' ' },
      { labor: -5 },
      { reason: ' ' },
      { extra: 1 },
    ])
      assert.equal((await rev({ form: formB, ...b })).status, 400, JSON.stringify(b))
    assert.equal((await send(`/${d1.id}/revise`, { form: formB }, tech)).status, 400)
    for (const u of [nobody, owner, finance]) assert.equal((await rev({ form: formB }, u)).status, 403)
    await refuse2(await rev({ form: formB }, tech3), 404, 'NOT_FOUND')
    await refuse2(await rev({ form: formB }, tech2), 403, 'NOT_AUTHOR')
    await refuse2(await rev({ form: formB }, tech, { match: 9 }), 412, 'STALE_VERSION')
    await refuse2(await rev({ form: randomUUID() }), 422, 'INVALID_FORM')
    await refuse2(await rev({ form: await form(wB) }), 422, 'INVALID_FORM')
    const formOfB = (await dRow(dB)).form
    await refuse2(await rev({ form: formOfB }), 422, 'INVALID_FORM')
    const rk = randomUUID()
    const rvd = await rev({ form: formB }, tech, { key: rk })
    assert.equal(rvd.status, 200, JSON.stringify(await rvd.clone().json()))
    const rr = await g(rvd)
    assert.deepEqual([rr.version, rr.state], [4, 'draft'])
    assert.deepEqual(await g(await rev({ form: formB }, tech, { key: rk, match: 3 })), rr)
    const after = await dRow(d1.id)
    assert.deepEqual(
      [after.form, after.findings, after.proposed, Number(after.labor), after.state, after.symptoms],
      [
        formB,
        'Worn belt, tensioner at 40Nm',
        'Replace belt and tensioner',
        60000,
        'draft',
        'Noise from the engine',
      ],
    )
    const kept = (
      await q.query(
        `select before_data,reason from audit_event where target=$1 and action='diagnosis_revise'`,
        [d1.id],
      )
    ).rows[0]
    assert.deepEqual(
      [
        kept.reason,
        kept.before_data.findings,
        kept.before_data.labor,
        kept.before_data.form,
        kept.before_data.state,
      ],
      ['Added torque values', 'Worn belt', 45000, payload.form, 'returned'],
    )
    await refuse2(await rev({ form: formB }), 409, 'NOT_RETURNED')
    assert.deepEqual(await g(await get(`/${d1.id}/cost`, finance)), { id: d1.id, labor: 60000 })
    // A form already used by another diagnosis cannot be reused.
    // Submit again and validate.
    assert.equal((await act(d1.id, 'submit', undefined, tech)).status, 200)
    const val = await act(d1.id, 'decide', { decision: 'validate' }, sup)
    assert.equal(val.status, 200)
    const valBody = await g(val)
    assert.deepEqual([valBody.state, valBody.version], ['validated', 6])
    await refuse2(
      await act(d1.id, 'decide', { decision: 'return', reason: 'x' }, sup),
      409,
      'NOT_SUBMITTED',
    )
    // With nothing open, the work order can have a new diagnosis; reassigning ends one too.
    const d2 = await make1(wA, tech, { workshop: shop })
    assert.equal((await act(d2.id, 'submit', undefined, tech)).status, 200)
    const re = await act(
      d2.id,
      'decide',
      { decision: 'reassign', reason: 'Needs the other workshop' },
      sup,
    )
    assert.equal((await g(re)).state, 'reassigned')
    await refuse2(await act(d2.id, 'submit', undefined, tech), 409, 'NOT_DRAFT')
    assert.equal((await send('', await body(wA), tech)).status, 200)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from diagnosis where work=any($1)', [L.works])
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
