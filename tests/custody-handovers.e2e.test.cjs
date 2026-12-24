require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('handovers: seal, sign and verify', { timeout: 180000 }, async () => {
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
    const ops = await account('staff', [
        ['get_handovers', 'organization'],
        ['get_handovers_id', 'organization'],
        ['get_handovers_id_packet', 'organization'],
        ['get_handovers_id_summary', 'organization'],
        ['post_handovers_id_submit', 'organization'],
        ['post_handovers_id_verify', 'organization'],
      ]),
      crew = await account('staff', [
        ['get_handovers_id_packet', 'assigned'],
        ['get_handovers_id_summary', 'assigned'],
        ['post_handovers_id_sign', 'assigned'],
      ]),
      crew2 = await account('staff', [
        ['get_handovers_id_packet', 'assigned'],
        ['post_handovers_id_sign', 'assigned'],
        ['post_handovers_id_verify', 'assigned'],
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

    const base = url.replace('/requests', '/handovers')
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
    const caps = async (id) =>
      (
        await q.query('select capacity from signature where handover=$1 order by capacity', [id])
      ).rows.map((r) => r.capacity)

    const wP = await world('pending')
    // The owner's representative may take the car in, but not collect it.
    const repRow = async (w, flags) => {
      const id = randomUUID()
      L.reps.push(id)
      await q.query(
        `insert into representative(id,owner,request,name,phone,delegate,can_request,pickup,collection,authorized_at) values($1,$2,$3,'R','+201000000009',$4,false,$5,$6,now())`,
        [id, owner.id, w.req, rep.p, flags[0], flags[1]],
      )
    }
    await repRow(wP, [true, false])

    // Who may call.
    const hA = await draftOf(wP)
    for (const [m, p] of [
      ['get', ''],
      ['get', '/' + hA],
      ['get', `/${hA}/packet`],
      ['get', `/${hA}/summary`],
      ['post', `/${hA}/sign`],
      ['post', `/${hA}/submit`],
      ['post', `/${hA}/verify`],
    ]) {
      const r = m === 'get' ? await get(p) : await send(p, {}, undefined, { match: 1 })
      assert.equal(r.status, 401, m + p)
    }
    for (const p of ['', '/' + hA, `/${hA}/packet`]) {
      for (const u of [nobody, owner]) assert.equal((await get(p, u)).status, 403, p)
    }
    assert.equal((await get(`/${hA}/summary`, nobody)).status, 403)
    for (const [p, b] of [
      [`/${hA}/submit`, { evidence: [] }],
      [`/${hA}/verify`, { decision: 'approve' }],
    ]) {
      for (const u of [nobody, owner, crew])
        assert.equal((await send(p, b, u, { match: 1 })).status, 403, p)
    }
    assert.equal(
      (await send(`/${hA}/sign`, { digest: 'a'.repeat(64), proof: randomUUID() }, ops, { match: 1 }))
        .status,
      403,
    )

    // Reading a draft.
    const one = await get('/' + hA, ops)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    assert.equal(one.headers.get('cache-control'), 'no-store')
    const shown = await one.json()
    assert.deepEqual(Object.keys(shown).sort(), [
      'belongings',
      'captured',
      'created_at',
      'custody',
      'damage',
      'exterior',
      'from_party',
      'fuel_pct',
      'id',
      'interior',
      'job',
      'keys',
      'kind',
      'location',
      'mileage',
      'state',
      'to_party',
      'updated_at',
      'version',
    ])
    assert.deepEqual(
      [shown.state, shown.job, shown.custody, shown.mileage],
      ['draft', wP.id, wP.custody, 1200],
    )
    assert.equal((await get('/nope', ops)).status, 400)
    assert.equal((await get('/' + randomUUID(), ops)).status, 404)
    await refuse2(await get(`/${hA}/packet`, ops), 409, 'NOT_SEALED')
    await refuse2(await get(`/${hA}/summary`, ops), 409, 'NOT_SEALED')
    await refuse2(await get(`/${hA}/summary`, owner), 404, 'NOT_FOUND')
    const ids = async (qs, u = ops) => (await (await get(qs, u)).json()).items.map((i) => i.id)
    assert.deepEqual(await ids('?job=' + wP.id), [hA])
    assert.deepEqual(await ids('?custody=' + wP.custody + '&state=draft'), [hA])
    assert.deepEqual(await ids('?custody=' + wP.custody + '&state=pending'), [])
    assert.deepEqual(await ids('?job=' + randomUUID()), [])
    assert.deepEqual(await ids('?verifier=' + ops.id + '&job=' + wP.id), [])
    for (const b of ['?limit=0', '?job=x', '?state=lost', '?cursor=zzz', '?kind=x'])
      assert.equal((await get(b, ops)).status, 400, b)
    const wX = await world('pending', { coordinator: ops.id })
    const hX = await draftOf(wX)
    assert.equal((await get('/' + hX, crew)).status, 403)
    // The crew reaches what they coordinate, through the packet grant.
    assert.equal((await get(`/${hX}/packet`, crew)).status, 404)

    // Paging walks every handover of a custody without gaps.
    const wPg = await world('held')
    const pg = [
      await draftOf(wPg, { kind: 'workshop' }),
      await draftOf(wPg, { kind: 'partner' }),
      await draftOf(wPg, { kind: 'internal' }),
    ]
    const walked = []
    let next = ''
    for (let n = 0; n < 6; n++) {
      const page = await (await get(`?custody=${wPg.custody}&limit=2${next}`, ops)).json()
      walked.push(...page.items.map((i) => i.id))
      if (!page.next_cursor) break
      next = '&cursor=' + encodeURIComponent(page.next_cursor)
    }
    assert.deepEqual([...walked].sort(), [...pg].sort())
    assert.deepEqual(
      await ids(
        `?custody=${wPg.custody}&updated_after=${encodeURIComponent(new Date(Date.now() + 60000).toISOString())}`,
      ),
      [],
    )

    // Submitting: the body.
    for (const b of [
      {},
      { evidence: 'a' },
      { evidence: ['nope'] },
      { evidence: [], lat: 31 },
      { evidence: [], pin_at: 'soon' },
      { evidence: [], lat: 91, lon: 1 },
      { evidence: [], exception: 'x' },
      { evidence: [], extra: 1 },
      [],
    ])
      assert.equal((await submit(hA, b, ops, { match: 1 })).status, 400, JSON.stringify(b))
    assert.equal((await submit(hA, { evidence: [] }, ops, { match: 1, nokey: true })).status, 400)
    assert.equal((await send(`/${hA}/submit`, { evidence: [] }, ops)).status, 400)
    assert.equal((await submit('nope', { evidence: [] }, ops, { match: 1 })).status, 400)
    await refuse2(await submit(randomUUID(), { evidence: [] }, ops, { match: 1 }), 404, 'NOT_FOUND')
    await refuse2(await submit(hA, { evidence: [] }, ops, { match: 9 }), 412, 'STALE_VERSION')
    await refuse2(await submit(hA, { evidence: [] }), 422, 'LOCATION_EVIDENCE_REQUIRED')
    await refuse2(
      await submit(hA, { evidence: [], pin_at: when(30), lat: 31.2, lon: 29.9 }),
      422,
      'INVALID_PIN',
    )
    await refuse2(
      await submit(hA, { evidence: [], pin_at: when(-10), lat: 31.2, lon: 29.9 }),
      422,
      'INVALID_PIN',
    )
    await refuse2(await submit(hA, { evidence: [], ...fresh() }), 422, 'EVIDENCE_REQUIRED')
    const photo1 = await assetOf(),
      photo2 = await assetOf(),
      dirty = await assetOf({ state: 'quarantined' }),
      theirs = await assetOf({ owner: crew.p })
    for (const bad of [[dirty], [theirs], [randomUUID()], [photo1, dirty]])
      await refuse2(await submit(hA, { evidence: bad, ...fresh() }), 422, 'INVALID_EVIDENCE')
    const exPending = await exceptionOf('pending'),
      exOk = await exceptionOf('approved'),
      exNo = await exceptionOf('rejected')
    await refuse2(
      await submit(hA, { evidence: [photo1], ...fresh(), exception: randomUUID() }),
      422,
      'INVALID_EXCEPTION',
    )
    await refuse2(
      await submit(hA, { evidence: [photo1], ...fresh(), exception: exNo }),
      422,
      'INVALID_EXCEPTION',
    )
    const hGap = await draftOf(wP, { kind: 'workshop', damage: null })
    await refuse2(await submit(hGap, { evidence: [photo1], ...fresh() }), 422, 'INCOMPLETE_CHECKLIST')
    // Nothing of a refused call stays behind.
    assert.deepEqual(
      [(await rowOf(hA)).state, (await rowOf(hA)).version, (await rowOf(hA)).digest],
      ['draft', 1, null],
    )
    assert.equal((await q.query(`select 1 from attachment where target=$1`, [hA])).rowCount, 0)

    // Sealing.
    const body = { evidence: [photo1, photo2], ...fresh() }
    const sealed = await submit(hA, body, ops, { key: 'seal-' + tag })
    assert.equal(sealed.status, 200, JSON.stringify(await sealed.clone().json()))
    const rec = await sealed.json()
    assert.deepEqual(
      [rec.id, rec.version, rec.state, rec.related],
      [hA, 2, 'pending', [wP.custody, wP.id]],
    )
    assert.equal(sealed.headers.get('etag'), '"2"')
    const hRow = await rowOf(hA)
    assert.match(hRow.digest, /^[0-9a-f]{64}$/)
    assert.deepEqual([hRow.state, Number(hRow.lat), Number(hRow.lon)], ['pending', 31.2, 29.9])
    const vis = (await q.query(`select visibility from attachment where target=$1`, [hA])).rows.map(
      (r) => r.visibility,
    )
    assert.deepEqual(vis, ['related', 'related'])
    const again = await submit(hA, body, ops, { key: 'seal-' + tag, match: 1 })
    assert.deepEqual(await again.json(), rec)
    assert.equal(await verOf(hA), 2)
    await refuse2(
      await submit(hA, { ...body, evidence: [photo1] }, ops, { key: 'seal-' + tag, match: 1 }),
      409,
      'IDEMPOTENCY_CONFLICT',
    )
    await refuse2(await submit(hA, { evidence: [] }), 409, 'NOT_DRAFT')

    // The sealed packet and its summary.
    const pk = await (await get(`/${hA}/packet`, ops)).json()
    assert.deepEqual(Object.keys(pk).sort(), [
      'captured',
      'digest',
      'id',
      'kind',
      'location',
      'pin_at',
      'state',
    ])
    assert.deepEqual([pk.state, pk.digest, pk.kind], ['pending', hRow.digest, 'pickup'])
    assert.equal((await get(`/${hA}/packet`, crew)).status, 200)
    const sm = await get(`/${hA}/summary`, owner)
    assert.equal(sm.status, 200)
    const summary = await sm.json()
    assert.deepEqual(Object.keys(summary).sort(), [
      'belongings',
      'captured',
      'damage',
      'digest',
      'evidence',
      'exterior',
      'fuel_pct',
      'id',
      'interior',
      'keys',
      'kind',
      'location',
      'mileage',
      'state',
    ])
    assert.deepEqual([...summary.evidence].sort(), [photo1, photo2].sort())
    assert.equal(summary.digest, hRow.digest)
    assert.equal((await get(`/${hA}/summary`, rep)).status, 200)
    assert.equal((await get(`/${hA}/summary`, crew)).status, 200)
    await refuse2(await get(`/${hA}/summary`, stranger), 404, 'NOT_FOUND')
    // Only files that passed the scan, and only the ones the packet shares.
    await q.query(`update asset set state='quarantined' where id=$1`, [photo2])
    assert.deepEqual((await (await get(`/${hA}/summary`, owner)).json()).evidence, [photo1])
    await q.query(`update asset set state='clean' where id=$1`, [photo2])
    await q.query(`update attachment set visibility='operations' where asset=$1`, [photo2])
    assert.deepEqual((await (await get(`/${hA}/summary`, owner)).json()).evidence, [photo1])
    assert.equal((await (await get(`/${hA}/summary`, crew)).json()).evidence.length, 2)
    await q.query(`update attachment set visibility='related' where asset=$1`, [photo2])

    // Signing.
    for (const b of [
      {},
      { digest: 'abc', proof: randomUUID() },
      { digest: hRow.digest },
      { digest: hRow.digest, proof: 'x' },
      { digest: hRow.digest, proof: randomUUID(), extra: 1 },
    ])
      assert.equal((await send(`/${hA}/sign`, b, owner)).status, 400, JSON.stringify(b))
    assert.equal(
      (await send(`/${hA}/sign`, { digest: hRow.digest, proof: randomUUID() }, owner, { nokey: true }))
        .status,
      400,
    )
    await refuse2(await signAs(hA, stranger), 404, 'NOT_FOUND')
    await refuse2(await signAs(hA, owner, { digest: 'f'.repeat(64) }), 412, 'PACKET_CHANGED')
    await refuse2(
      await send(`/${hA}/sign`, { digest: hRow.digest, proof: randomUUID() }, owner),
      422,
      'INVALID_PROOF',
    )
    for (const proof of [
      await assetOf({ owner: owner.p, state: 'quarantined' }),
      await assetOf({ owner: crew.p }),
      photo1,
    ])
      await refuse2(
        await send(`/${hA}/sign`, { digest: hRow.digest, proof }, owner),
        422,
        'INVALID_PROOF',
      )
    assert.deepEqual(await caps(hA), [])
    // Verification needs both sides, so a lone customer signature is not enough.
    const s1 = await signAs(hA, owner)
    assert.equal(s1.status, 200, JSON.stringify(await s1.clone().json()))
    const sigRec = await s1.json()
    assert.deepEqual([sigRec.version, sigRec.state, sigRec.related], [1, 'signed', [hA, wP.id]])
    assert.deepEqual(await caps(hA), ['customer'])
    await refuse2(await signAs(hA, owner), 409, 'ALREADY_SIGNED')
    await refuse2(await verify(hA, { decision: 'approve' }), 409, 'SIGNATURES_MISSING')
    assert.equal((await rowOf(hA)).state, 'pending')
    const s2 = await signAs(hA, rep)
    assert.equal(s2.status, 200, JSON.stringify(await s2.clone().json()))
    assert.deepEqual(await caps(hA), ['customer', 'representative'])
    await refuse2(await verify(hA, { decision: 'approve' }), 409, 'SIGNATURES_MISSING')
    const s3 = await signAs(hA, crew)
    assert.equal(s3.status, 200, JSON.stringify(await s3.clone().json()))
    assert.deepEqual(await caps(hA), ['customer', 'field', 'representative'])
    const sigRow = (await q.query(`select * from signature where signer=$1`, [crew.p])).rows[0]
    assert.deepEqual([sigRow.capacity, sigRow.party, sigRow.digest], ['field', 'field', hRow.digest])

    // Reviewing: the body, the gates and the outcome.
    for (const b of [
      {},
      { decision: 'x' },
      { decision: 'return' },
      { decision: 'return', reason: ' ' },
      { decision: 'approve', extra: 1 },
      { decision: 'approve', exception: 'x' },
      { decision: 'approve', reason: 5 },
    ])
      assert.equal((await verify(hA, b, ops, { match: 2 })).status, 400, JSON.stringify(b))
    assert.equal((await verify(hA, { decision: 'approve' }, ops, { nokey: true, match: 2 })).status, 400)
    assert.equal((await send(`/${hA}/verify`, { decision: 'approve' }, ops)).status, 400)
    await refuse2(await verify(hA, { decision: 'approve' }, ops, { match: 9 }), 412, 'STALE_VERSION')
    await refuse2(
      await verify(randomUUID(), { decision: 'approve' }, ops, { match: 2 }),
      404,
      'NOT_FOUND',
    )
    await refuse2(
      await verify(hA, { decision: 'approve', exception: exPending }),
      422,
      'INVALID_EXCEPTION',
    )
    // A packet changed after sealing is no longer the one that was signed.
    await q.query(`update handover set mileage=mileage+1 where id=$1`, [hA])
    await refuse2(await verify(hA, { decision: 'approve' }), 409, 'PACKET_CHANGED')
    await q.query(`update handover set mileage=mileage-1 where id=$1`, [hA])
    const custodyBefore = (await q.query('select version,state from custody where id=$1', [wP.custody]))
      .rows[0]
    assert.equal(custodyBefore.state, 'pending')
    const done = await verify(hA, { decision: 'approve' }, ops, { key: 'ok-' + tag })
    assert.equal(done.status, 200, JSON.stringify(await done.clone().json()))
    const dRec = await done.json()
    assert.deepEqual([dRec.version, dRec.state, dRec.related], [3, 'verified', [wP.custody, wP.id]])
    const vRow = await rowOf(hA)
    assert.deepEqual([vRow.state, vRow.verifier, vRow.verified_at !== null], ['verified', ops.id, true])
    const held = (await q.query('select version,state from custody where id=$1', [wP.custody])).rows[0]
    assert.deepEqual([held.state, held.version], ['held', custodyBefore.version + 1])
    assert.deepEqual(
      await (await verify(hA, { decision: 'approve' }, ops, { key: 'ok-' + tag, match: 2 })).json(),
      dRec,
    )
    await refuse2(await verify(hA, { decision: 'approve' }), 409, 'NOT_PENDING')
    await refuse2(await signAs(hA, crew), 409, 'NOT_PENDING')
    const audit = (
      await q.query(`select action from audit_event where target=$1 order by action`, [hA])
    ).rows.map((r) => r.action)
    assert.deepEqual(audit, [
      'handover_sign',
      'handover_sign',
      'handover_sign',
      'handover_submit',
      'handover_verify',
    ])
    assert.equal((await get('/' + hA, ops).then((r) => r.json())).state, 'verified')
    assert.deepEqual(await ids('?verifier=' + ops.id + '&job=' + wP.id), [hA])

    // Sending a packet back, for a stated reason.
    const wR = await world('held')
    const hR = await draftOf(wR, { kind: 'workshop' })
    await seal(hR)
    await signAs(hR, owner)
    const back = await verify(hR, { decision: 'return', reason: 'Photos are blurred' })
    assert.equal(back.status, 200)
    assert.deepEqual([(await back.json()).state, (await rowOf(hR)).state], ['returned', 'returned'])
    assert.equal(
      (await q.query('select state from custody where id=$1', [wR.custody])).rows[0].state,
      'held',
    )
    assert.equal(
      (
        await q.query(`select reason from audit_event where target=$1 AND action='handover_return'`, [
          hR,
        ])
      ).rows[0].reason,
      'Photos are blurred',
    )
    await refuse2(await submit(hR, { evidence: [] }), 409, 'NOT_DRAFT')
    await refuse2(await signAs(hR, crew), 409, 'NOT_PENDING')

    // A missing pin needs an approved exception, and a missing signature too.
    const wE = await world('held')
    const hE = await draftOf(wE, { kind: 'workshop' })
    const photoE = await assetOf()
    assert.equal((await submit(hE, { evidence: [photoE], exception: exPending })).status, 200)
    await signAs(hE, owner)
    await signAs(hE, crew)
    await refuse2(await verify(hE, { decision: 'approve' }), 409, 'LOCATION_EVIDENCE_MISSING')
    await refuse2(
      await verify(hE, { decision: 'approve', exception: exPending }),
      422,
      'INVALID_EXCEPTION',
    )
    const okE = await verify(hE, { decision: 'approve', exception: exOk })
    assert.equal(okE.status, 200, JSON.stringify(await okE.clone().json()))
    assert.equal((await rowOf(hE)).exception, exOk)
    const wS = await world('held')
    const hS = await draftOf(wS, { kind: 'workshop', exception: exOk })
    await seal(hS)
    assert.equal((await verify(hS, { decision: 'approve' })).status, 200)
    assert.equal((await rowOf(hS)).state, 'verified')

    // Nobody verifies a packet they signed.
    const wV = await world('held', { coordinator: crew2.id })
    const hV = await draftOf(wV, { kind: 'workshop' })
    await seal(hV)
    await signAs(hV, owner)
    await signAs(hV, crew2)
    await refuse2(await verify(hV, { decision: 'approve' }, crew2), 403, 'VERIFIER_SIGNED')
    assert.equal((await rowOf(hV)).state, 'pending')

    // A pickup only fits a vehicle not yet held.
    const wW = await world('held')
    const hW = await draftOf(wW)
    await seal(hW)
    await signAs(hW, owner)
    await signAs(hW, crew)
    await refuse2(await verify(hW, { decision: 'approve' }), 409, 'WRONG_CUSTODY_STATE')
    assert.equal((await rowOf(hW)).state, 'pending')

    // The final return closes the custody and ends the vehicle's tracking.
    const wF = await world('held')
    await repRow(wF, [true, false])
    const authority = randomUUID(),
      tracking = randomUUID()
    await q.query(
      `insert into location_authority(id,vehicle,device,authority,authorized_by,start_at) values($1,$2,'dev','ops',$3,now() - interval '1 day')`,
      [authority, wF.vehicle, ops.id],
    )
    await q.query(
      `insert into tracking(id,job,vehicle,device,authority,starts,state) values($1,$2,$3,'dev',$4,now() - interval '1 hour','active')`,
      [tracking, wF.id, wF.vehicle, authority],
    )
    const hF = await draftOf(wF, { kind: 'return' })
    await seal(hF)
    // The representative was not authorized to collect.
    await refuse2(await signAs(hF, rep), 403, 'SIGNER_NOT_AUTHORIZED')
    await signAs(hF, owner)
    await signAs(hF, crew)
    const fin = await verify(hF, { decision: 'approve' })
    assert.equal(fin.status, 200, JSON.stringify(await fin.clone().json()))
    const closedC = (await q.query('select state,returned from custody where id=$1', [wF.custody]))
      .rows[0]
    assert.deepEqual([closedC.state, closedC.returned !== null], ['returned', true])
    const ended = (await q.query('select state,ends from tracking where id=$1', [tracking])).rows[0]
    assert.deepEqual([ended.state, ended.ends !== null], ['ended', true])

    // A vehicle goes home only when nothing on its custody stands in the way (BR-DEL-02, BR-QAC-05).
    const returnPacket = async (w) => {
      const h = await draftOf(w, { kind: 'return' })
      await seal(h)
      await signAs(h, owner)
      await signAs(h, crew)
      return h
    }
    const custodyState = async (w) =>
      (await q.query('select state from custody where id=$1', [w.custody])).rows[0].state
    const inspect = async (workId, result, critical, age) => {
      const sub = randomUUID(),
        rep = randomUUID()
      L.subs.push(sub)
      L.qcs.push(rep)
      await q.query(`insert into submission(id,template,work,captured) values($1,$2,$3,now())`, [
        sub,
        L.templates[2],
        workId,
      ])
      await q.query(
        `insert into qc_report(id,work,form,method,reviewer,findings,critical,result,created_at)
 values($1,$2,$3,'remote',$4,'f',$5,$6,now()-($7::int*interval '1 minute'))`,
        [rep, workId, sub, ops.id, critical, result, age],
      )
    }
    const blocked = async (h, w) => {
      await refuse2(await verify(h, { decision: 'approve' }), 409, 'RELEASE_BLOCKED')
      assert.equal(await custodyState(w), 'held', 'a refused return leaves the vehicle in custody')
      assert.equal((await rowOf(h)).state, 'pending', 'and the packet still waiting')
    }
    // A failed critical inspection blocks it; a later passing inspection lifts the block
    const wQ = await world('held')
    const woQ = await work(wQ, 'completed', [['fail', true, 10]])
    const hQ = await returnPacket(wQ)
    await blocked(hQ, wQ)
    await inspect(woQ, 'pass', false, 1)
    assert.equal((await verify(hQ, { decision: 'approve' })).status, 200)
    assert.equal(await custodyState(wQ), 'returned')
    // An unpaid invoice blocks it until the money is settled
    const wB = await world('held')
    const invB = randomUUID()
    await q.query(
      `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state) values($1,$2,1,$3,'EGP',0,0,100,'issued')`,
      [invB, 'IV' + invB.slice(0, 10), wB.id],
    )
    const hB = await returnPacket(wB)
    await blocked(hB, wB)
    await q.query(`update invoice set state='settled' where id=$1`, [invB])
    assert.equal((await verify(hB, { decision: 'approve' })).status, 200)
    // Another job on the same custody counts too: its open work, then its missing inspection, block the return
    const wL = await world('held')
    const second = await job({ vehicle: wL.vehicle, coordinator: crew.id })
    await q.query('update job set custody=$1 where id=$2', [wL.custody, second.id])
    const woL = await work(second, 'in_progress')
    const hL = await returnPacket(wL)
    await blocked(hL, wL)
    await q.query(`update work_order set state='completed' where id=$1`, [woL])
    await blocked(hL, wL)
    await inspect(woL, 'pass', false, 1)
    assert.equal((await verify(hL, { decision: 'approve' })).status, 200)
    // New linked work attached at the same moment as the return: the vehicle never leaves with that work open
    const linker = await account('staff', [['post_jobs_id_custody', 'organization']])
    const api = (await app.getUrl()) + '/api/v1'
    for (let n = 0; n < 4; n++) {
      const w = await world('held')
      const h = await returnPacket(w)
      const late = await job({ vehicle: w.vehicle, coordinator: crew.id })
      await work(late, 'in_progress')
      const version = (await row(late.id)).version
      const [ret, att] = await Promise.all([
        verify(h, { decision: 'approve' }),
        fetch(`${api}/jobs/${late.id}/custody`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer ' + linker.token,
            'if-match': '"' + version + '"',
            'idempotency-key': randomUUID(),
          },
          body: JSON.stringify({ vehicle: w.vehicle }),
        }),
      ])
      assert.equal(
        att.status < 300,
        true,
        'attach ' + att.status + JSON.stringify(await att.clone().json()),
      )
      const home = (await custodyState(w)) === 'returned'
      const lateChain = (await q.query('select custody from job where id=$1', [late.id])).rows[0].custody
      // Either the return came first and the new work starts a new chain, or the new work was seen and held the vehicle.
      if (home)
        assert.notEqual(lateChain, w.custody, 'new work cannot sit on a chain that has gone home')
      else assert.equal(ret.status, 409)
      assert.ok(ret.status === 200 || ret.status === 409)
    }
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from invoice where job in ${jobs}`, [L.vehicles])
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
