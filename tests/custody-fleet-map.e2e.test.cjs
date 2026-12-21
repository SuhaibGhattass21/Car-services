require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('fleet map: units with freshness', { timeout: 180000 }, async () => {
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
    const ops = await account('staff', [['get_fleet_map', 'organization']]),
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

    const base = url.replace('/requests', '/fleet/map')
    const get = (path, u) =>
      fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const mkDistrict = async (k) => {
      const d = randomUUID(),
        t = randomUUID()
      await q.query(`insert into district(id,code,name,boundary,active) values($1,$2,'D','{}',true)`, [
        d,
        'dc' + tag + k,
      ])
      await q.query(
        `insert into team(id,district,name,skills,status) values($1,$2,$3,'[]','available')`,
        [t, d, 'tm' + tag + k],
      )
      return { d, t }
    }
    const A = await mkDistrict('a'),
      B = await mkDistrict('b')
    const mkUnit = async (team) => {
      const id = randomUUID()
      await q.query(
        `insert into fleet_unit(id,plate,kind,capacity,team,odometer,status) values($1,$2,'van','2',$3,100,'available')`,
        [id, 'pl' + id.slice(0, 8) + tag, team],
      )
      return id
    }
    const feed = async (unit, state, readings) => {
      const auth = randomUUID(),
        trk = randomUUID()
      await q.query(
        `insert into location_authority(id,unit,device,authority,authorized_by,start_at) values($1,$2,'dev','ops',$3,now() - interval '1 day')`,
        [auth, unit, ops.id],
      )
      await q.query(
        `insert into tracking(id,unit,device,authority,starts,state) values($1,$2,'dev',$3,now() - interval '1 day',$4)`,
        [trk, unit, auth, state],
      )
      let k = 0
      for (const [ageSeconds, lat, lon] of readings)
        await q.query(
          `insert into position(id,tracking,event_key,captured,received,lat,lon,source)
 values($1,$2,$3,now() - ($4::int * interval '1 second'),now(),$5,$6,'gps')`,
          [randomUUID(), trk, 'k' + ++k, ageSeconds, lat, lon],
        )
    }
    const uLive = await mkUnit(A.t),
      uStale = await mkUnit(A.t),
      uEnded = await mkUnit(A.t),
      uNone = await mkUnit(A.t),
      uOther = await mkUnit(B.t),
      uNoTeam = await mkUnit(null)
    await feed(uLive, 'active', [[30, 31.2, 29.9]])
    await feed(uStale, 'active', [
      [2400, 10, 10],
      [1200, 31.25, 29.95],
    ])
    await feed(uEnded, 'ended', [[60, 31.3, 30]])
    await feed(uOther, 'active', [[10, 31.4, 30.1]])

    // Who may call.
    assert.equal((await get('')).status, 401)
    for (const u of [nobody, owner]) assert.equal((await get('', u)).status, 403)

    // Freshness and last reliable coordinates.
    const mapOf = async (qs) => {
      const r = await get(qs, ops)
      assert.equal(r.status, 200)
      assert.equal(r.headers.get('cache-control'), 'no-store')
      return await r.json()
    }
    const inA = await mapOf('?district=' + A.d)
    const by = Object.fromEntries(inA.items.map((i) => [i.subject, i]))
    assert.deepEqual(Object.keys(by).sort(), [uLive, uStale, uEnded, uNone].sort())
    assert.equal(by[uLive].status, 'live')
    assert.deepEqual([by[uLive].lat, by[uLive].lon], [31.2, 29.9])
    assert.ok(Math.abs(Date.now() - Date.parse(by[uLive].captured)) < 120000)
    assert.equal(by[uStale].status, 'stale')
    assert.deepEqual([by[uStale].lat, by[uStale].lon], [31.25, 29.95])
    assert.equal(by[uEnded].status, 'stale')
    assert.deepEqual([by[uEnded].lat, by[uEnded].lon], [31.3, 30])
    assert.deepEqual(by[uNone], { subject: uNone, status: 'unavailable' })
    assert.deepEqual(Object.keys(by[uLive]).sort(), ['captured', 'lat', 'lon', 'status', 'subject'])

    // The district filter.
    const inB = await mapOf('?district=' + B.d)
    assert.deepEqual(
      inB.items.map((i) => i.subject),
      [uOther],
    )
    assert.equal(inB.items[0].status, 'live')
    const everything = await mapOf('?limit=100')
    const seen = everything.items.map((i) => i.subject)
    for (const u of [uLive, uStale, uEnded, uNone, uOther, uNoTeam]) assert.ok(seen.includes(u))
    assert.deepEqual((await mapOf('?district=' + randomUUID())).items, [])

    // Paging walks the district without gaps or repeats.
    const walked = []
    let cursor = ''
    for (let i = 0; i < 6; i++) {
      const page = await mapOf(`?district=${A.d}&limit=3${cursor}`)
      walked.push(...page.items.map((x) => x.subject))
      if (!page.next_cursor) break
      cursor = '&cursor=' + encodeURIComponent(page.next_cursor)
    }
    assert.deepEqual([...walked].sort(), [uLive, uStale, uEnded, uNone].sort())
    assert.equal(new Set(walked).size, 4)

    // updated_after.
    const future = encodeURIComponent(new Date(Date.now() + 60000).toISOString())
    assert.deepEqual((await mapOf(`?district=${A.d}&updated_after=${future}`)).items, [])
    const past = encodeURIComponent(new Date(Date.now() - 3600000).toISOString())
    assert.equal((await mapOf(`?district=${A.d}&updated_after=${past}`)).items.length, 4)

    // A reading that arrives now turns the unit live.
    await feed(uNone, 'active', [[5, 30.9, 29.8]])
    const after = (await mapOf('?district=' + A.d)).items.find((i) => i.subject === uNone)
    assert.equal(after.status, 'live')

    for (const b of ['?limit=0', '?cursor=zzz', '?district=x', '?status=live'])
      assert.equal((await get(b, ops)).status, 400, b)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from task where id=any($1)', [L.tasks])
    const units = `(select id from fleet_unit where plate like $1)`
    await run(
      `delete from position where tracking in (select id from tracking where unit in ${units})`,
      ['pl%' + tag],
    )
    await run(`delete from tracking where unit in ${units}`, ['pl%' + tag])
    await run(`delete from location_authority where unit in ${units}`, ['pl%' + tag])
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
    await run('delete from fleet_unit where plate like $1', ['pl%' + tag])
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
