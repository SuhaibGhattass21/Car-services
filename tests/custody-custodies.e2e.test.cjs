require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('custody: custodies and the handover drafts that move a vehicle', { timeout: 180000 }, async () => {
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
        ['post_custodies_id_handovers', 'organization'],
        ['get_custodies', 'organization'],
        ['get_custodies_id', 'organization'],
      ]),
      cs = await account('staff', [
        ['get_custodies', 'organization'],
        ['get_custodies_id', 'organization'],
      ]),
      mine = await account('staff', [
        ['post_custodies_id_handovers', 'own'],
        ['get_custodies', 'own'],
        ['get_custodies_id', 'own'],
      ]),
      driver = await account('staff', [['post_custodies_id_handovers', 'own']]),
      nobody = await account('staff'),
      owner = await account('customer')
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

    const base = url.replace('/requests', '/custodies')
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
    const verOf = async (id) =>
      (await q.query('select version from custody where id=$1', [id])).rows[0].version
    const draft = async (id, b, u = ops, o = {}) =>
      send(`/${id}/handovers`, b, u, { match: o.match ?? (await verOf(id)), ...o })
    const refuse2 = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const custodyOf = async (jobId) =>
      (await q.query('select custody from job where id=$1', [jobId])).rows[0].custody

    // Custodies: one pending chain over two jobs, one held, one returned, one reached by a coordinator.
    const vA = await newVehicle(),
      vH = await newVehicle(),
      vR = await newVehicle(),
      vM = await newVehicle()
    const jA = await job({ custody: 'pending', vehicle: vA }),
      jB = await job({ vehicle: vA }),
      jH = await job({ custody: 'held', vehicle: vH }),
      jR = await job({ custody: 'returned', vehicle: vR }),
      jM = await job({ custody: 'pending', coordinator: mine.id, vehicle: vM })
    const cA = await custodyOf(jA.id),
      cH = await custodyOf(jH.id),
      cR = await custodyOf(jR.id),
      cM = await custodyOf(jM.id)
    await q.query('update job set custody=$1 where id=$2', [cA, jB.id])
    await q.query(`update custody set returned=now() where id=$1`, [cR])

    // Who may call, and what they see.
    assert.equal((await get('')).status, 401)
    for (const u of [nobody, owner]) {
      assert.equal((await get('', u)).status, 403)
      assert.equal((await get('/' + cA, u)).status, 403)
    }
    const one = await get('/' + cA, ops)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    assert.equal(one.headers.get('cache-control'), 'no-store')
    const shown = await one.json()
    assert.deepEqual(Object.keys(shown).sort(), [
      'created_at',
      'id',
      'opened',
      'state',
      'updated_at',
      'vehicle',
      'version',
    ])
    assert.deepEqual([shown.vehicle, shown.state], [vA, 'pending'])
    const closed = await (await get('/' + cR, cs)).json()
    assert.deepEqual([closed.state, typeof closed.returned], ['returned', 'string'])
    assert.equal((await get('/nope', ops)).status, 400)
    assert.equal((await get('/' + randomUUID(), ops)).status, 404)
    assert.equal((await get('/' + cM, mine)).status, 200)
    assert.equal((await get('/' + cA, mine)).status, 404)

    const ids = async (qs, u = ops) => (await (await get(qs, u)).json()).items.map((i) => i.id)
    const sorted = (x) => [...x].sort()
    assert.deepEqual(await ids(`?vehicle=${vA}`), [cA])
    assert.deepEqual(await ids(`?vehicle=${vH}&state=held`), [cH])
    assert.deepEqual(await ids(`?vehicle=${vH}&state=pending`), [])
    assert.deepEqual(await ids(`?vehicle=${vR}`, cs), [cR])
    assert.deepEqual(await ids(`?vehicle=${vM}`, mine), [cM])
    assert.deepEqual(await ids(`?vehicle=${vA}`, mine), [])
    assert.deepEqual(await ids(`?vehicle=${randomUUID()}`), [])
    const mineAll = await ids('?limit=100', mine)
    assert.ok(mineAll.includes(cM) && !mineAll.includes(cA))
    // Walk every page of what changed since this test began.
    const since = encodeURIComponent(new Date(Date.now() - 600000).toISOString())
    const walked = []
    let next = ''
    for (let n = 0; n < 60; n++) {
      const resp = await get(`?updated_after=${since}&limit=2${next}`, ops)
      const page = await resp.json()
      assert.equal(resp.status, 200, JSON.stringify(page))
      assert.ok(page.items.length <= 2)
      walked.push(...page.items.map((i) => i.id))
      if (!page.next_cursor) break
      next = '&cursor=' + encodeURIComponent(page.next_cursor)
    }
    assert.equal(new Set(walked).size, walked.length)
    assert.ok([cA, cH, cR, cM].every((c) => walked.includes(c)))
    const first = await (await get(`?updated_after=${since}&limit=2`, ops)).json()
    assert.equal(
      (await get(`?state=held&cursor=${encodeURIComponent(first.next_cursor)}`, ops)).status,
      400,
    )
    const after = encodeURIComponent(new Date(Date.now() + 60000).toISOString())
    assert.deepEqual(await ids(`?vehicle=${vA}&updated_after=${after}`), [])
    for (const b of ['?limit=0', '?vehicle=nope', '?state=lost', '?cursor=zzz', '?kind=x'])
      assert.equal((await get(b, ops)).status, 400, b)

    // Drafting a handover.
    const when = (mins) => new Date(Date.now() - mins * 60000).toISOString()
    const packet = (j, o = {}) => ({
      job: j.id,
      kind: 'pickup',
      from_party: 'Customer',
      to_party: 'Driver',
      location: 'Smouha, Alexandria',
      captured: when(5),
      ...o,
    })
    assert.equal((await send(`/${cA}/handovers`, packet(jA), undefined, { match: 1 })).status, 401)
    for (const u of [nobody, owner, cs])
      assert.equal((await draft(cA, packet(jA), u, { match: 1 })).status, 403)
    for (const b of [
      {},
      packet(jA, { kind: 'sale' }),
      packet(jA, { from_party: ' ' }),
      packet(jA, { location: '' }),
      packet(jA, { captured: 'soon' }),
      packet(jA, { job: 'nope' }),
      packet(jA, { lat: 31.2 }),
      packet(jA, { lon: 29.9 }),
      packet(jA, { lat: 91, lon: 29.9 }),
      packet(jA, { lat: 31.2, lon: 181 }),
      packet(jA, { pin_at: when(2) }),
      packet(jA, { fuel_pct: 101 }),
      packet(jA, { mileage: -1 }),
      packet(jA, { mileage: 1.5 }),
      packet(jA, { damage: ' ' }),
      packet(jA, { evidence: 'a' }),
      packet(jA, { evidence: ['nope'] }),
      packet(jA, { evidence: [cA, cA] }),
      packet(jA, { exception: 'nope' }),
      packet(jA, { extra: 1 }),
    ])
      assert.equal((await draft(cA, b, ops, { match: 1 })).status, 400, JSON.stringify(b))
    assert.equal((await draft(cA, packet(jA), ops, { match: 1, nokey: true })).status, 400)
    assert.equal((await send(`/${cA}/handovers`, packet(jA), ops)).status, 400)
    assert.equal((await q.query('select 1 from handover where custody=$1', [cA])).rowCount, 0)

    await refuse2(await draft(randomUUID(), packet(jA), ops, { match: 1 }), 404, 'NOT_FOUND')
    await refuse2(await draft(cA, packet(jA), mine, { match: 1 }), 404, 'NOT_FOUND')
    await refuse2(await draft(cA, packet(jA), ops, { match: 9 }), 412, 'STALE_VERSION')
    await refuse2(await draft(cA, packet(jH)), 422, 'JOB_NOT_IN_CUSTODY')
    await refuse2(await draft(cA, packet({ id: randomUUID() })), 422, 'JOB_NOT_IN_CUSTODY')
    await refuse2(await draft(cR, packet(jR, { kind: 'return' })), 409, 'CUSTODY_CLOSED')
    await refuse2(await draft(cA, packet(jA, { kind: 'workshop' })), 409, 'WRONG_CUSTODY_STATE')
    await refuse2(await draft(cH, packet(jH)), 409, 'WRONG_CUSTODY_STATE')
    await refuse2(await draft(cA, packet(jA, { captured: when(-10) })), 422, 'INVALID_CAPTURED')
    await refuse2(
      await draft(cA, packet(jA, { lat: 31.2, lon: 29.9, pin_at: when(-3), captured: when(5) })),
      422,
      'INVALID_PIN',
    )

    // Evidence and exceptions have to be real.
    const assetOf = async (o = {}) => {
      const id = randomUUID()
      assets.push(id)
      await q.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/jpeg',10,'x',$4)`,
        [id, o.owner === undefined ? ops.p : o.owner, 'ek/' + id, o.state ?? 'clean'],
      )
      return id
    }
    const photo1 = await assetOf(),
      photo2 = await assetOf(),
      dirty = await assetOf({ state: 'quarantined' }),
      theirs = await assetOf({ owner: mine.p })
    for (const bad of [[dirty], [theirs], [randomUUID()], [photo1, dirty]])
      await refuse2(await draft(cA, packet(jA, { evidence: bad })), 422, 'INVALID_EVIDENCE')
    const exceptionOf = async (state) => {
      const id = randomUUID()
      await q.query(
        `insert into exception_record(id,target_type,target,revision,action,requester,reason,state) values($1,'handover',$2,0,'missing_evidence',$3,$4,$5)`,
        [id, randomUUID(), ops.id, 'ex' + tag, state],
      )
      return id
    }
    const exPending = await exceptionOf('pending'),
      exOk = await exceptionOf('approved')
    await refuse2(await draft(cA, packet(jA, { exception: randomUUID() })), 422, 'INVALID_EXCEPTION')
    await refuse2(await draft(cA, packet(jA, { exception: exPending })), 422, 'INVALID_EXCEPTION')
    assert.equal((await q.query('select 1 from handover where custody=$1', [cA])).rowCount, 0)
    assert.equal(await verOf(cA), 1)

    // A full pickup draft.
    const key = randomUUID()
    const full = packet(jA, {
      lat: 31.2001,
      lon: 29.9187,
      pin_at: when(6),
      mileage: 45210,
      fuel_pct: 40,
      exterior: 'Scratch on left door',
      interior: 'Clean',
      damage: 'Left door scratch',
      belongings: 'Phone charger',
      keys: 'Two keys',
      note: 'Customer present',
      evidence: [photo1, photo2],
      exception: exOk,
    })
    const r1 = await draft(cA, full, ops, { key, match: 1 })
    assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
    assert.equal(r1.headers.get('etag'), '"1"')
    const rec = await r1.json()
    assert.deepEqual([rec.version, rec.state, rec.related], [1, 'draft', [cA, jA.id]])
    const row1 = (await q.query('select * from handover where id=$1', [rec.id])).rows[0]
    assert.deepEqual(
      [row1.custody, row1.job, row1.kind, row1.state, row1.digest, row1.verifier, row1.exception],
      [cA, jA.id, 'pickup', 'draft', null, null, exOk],
    )
    assert.deepEqual(
      [row1.lat, row1.lon, row1.mileage, row1.fuel_pct, row1.keys, row1.from_party, row1.to_party],
      ['31.200100', '29.918700', 45210, 40, 'Two keys', 'Customer', 'Driver'],
    )
    assert.deepEqual(
      (
        await q.query(`select asset,purpose,visibility from attachment where target=$1 order by asset`, [
          rec.id,
        ])
      ).rows.map((r) => [r.purpose, r.visibility]),
      [
        ['handover_evidence', 'operations'],
        ['handover_evidence', 'operations'],
      ],
    )
    assert.equal(await verOf(cA), 2)
    assert.deepEqual(
      (
        await q.query(`select actor from audit_event where target=$1 and action='handover_create'`, [
          rec.id,
        ])
      ).rows,
      [{ actor: ops.p }],
    )
    assert.equal((await (await draft(cA, full, ops, { key, match: 1 })).json()).id, rec.id)
    assert.equal((await draft(cA, { ...full, note: 'Other' }, ops, { key, match: 1 })).status, 409)
    assert.equal((await q.query('select 1 from handover where custody=$1', [cA])).rowCount, 1)
    // Files used once; the same job cannot have two unfinished pickups; another job on the chain can.
    await refuse2(await draft(cA, packet(jB, { evidence: [photo1] })), 422, 'INVALID_EVIDENCE')
    await refuse2(await draft(cA, packet(jA)), 409, 'HANDOVER_OPEN')
    assert.equal((await draft(cA, packet(jB, { from_party: 'Neighbour' }))).status, 200)
    assert.equal(await verOf(cA), 3)
    await q.query(`update handover set state='returned' where id=$1`, [rec.id])
    assert.equal((await draft(cA, packet(jA))).status, 200)

    // On a held vehicle the crew of a live dispatch can draft, and others cannot.
    const dist = randomUUID(),
      team = randomUUID(),
      dispatchId = randomUUID()
    await q.query(`insert into district(id,code,name,boundary,active) values($1,$2,'D','{}',true)`, [
      dist,
      'dc' + tag,
    ])
    await q.query(`insert into team(id,district,name,skills,status) values($1,$2,$3,'[]','busy')`, [
      team,
      dist,
      'tm' + tag,
    ])
    await refuse2(await draft(cH, packet(jH, { kind: 'workshop' }), driver), 404, 'NOT_FOUND')
    await q.query(
      `insert into dispatch(id,job,team,district,driver,origin,readiness,assigned,state) values($1,$2,$3,$4,$5,'o','{}',now(),'accepted')`,
      [dispatchId, jH.id, team, dist, driver.id],
    )
    const w = await draft(cH, packet(jH, { kind: 'workshop', to_party: 'Workshop 7' }), driver)
    assert.equal(w.status, 200, JSON.stringify(await w.clone().json()))
    const wrec = await w.json()
    assert.deepEqual(wrec.related, [cH, jH.id])
    assert.equal(
      (await q.query('select kind from handover where id=$1', [wrec.id])).rows[0].kind,
      'workshop',
    )
    await refuse2(await draft(cA, packet(jA, { kind: 'workshop' }), driver), 404, 'NOT_FOUND')
    // Once the dispatch is over, so is their reach.
    await q.query(`update dispatch set state='completed' where id=$1`, [dispatchId])
    await refuse2(await draft(cH, packet(jH, { kind: 'return' }), driver), 404, 'NOT_FOUND')
    assert.equal((await draft(cH, packet(jH, { kind: 'return' }), ops)).status, 200)
    assert.equal((await draft(cM, packet(jM), mine)).status, 200)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from task where id=any($1)', [L.tasks])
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
