require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('repair logs: record and read what was done on a work order', { timeout: 180000 }, async () => {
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
    const rl = (scope) => [
        ['get_repair_logs', scope],
        ['get_repair_logs_id', scope],
      ],
      tech = await account('staff', [...rl('assigned'), ['post_repair_logs', 'assigned']]),
      sup = await account('staff', [...rl('organization'), ['post_repair_logs', 'organization']]),
      reader = await account('staff', rl('organization')),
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
    const base = url.replace('/requests', '/repair-logs')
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
    const provider = async (active = true) => {
      const id = randomUUID()
      providers.push(id)
      await q.query(
        `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,$2,'workshop',false,'+201000000005','addr','{"people":[]}','[]',$3)`,
        [id, 'pv' + tag, active],
      )
      return id
    }
    const jA = await job({ coordinator: tech.id }),
      jB = await job({ coordinator: sup.id })
    const wA = await work(jA, 'in_progress'),
      wCancelled = await work(jA, 'cancelled'),
      wDone = await work(jA, 'completed'),
      wB = await work(jB, 'in_progress'),
      wPending = await work(jA, 'pending'),
      wAuthorized = await work(jA, 'authorized')
    const pv = await provider(),
      pvOff = await provider(false)
    const g = (r) => r.json()
    const fresh = (o = {}) => ({
      work: wA,
      performed: 'Replaced the belt',
      tests: 'Idle and load test',
      result: 'pass',
      completed: when(5),
      ...o,
    })
    const logRow = async (id) => (await q.query('select * from repair_log where id=$1', [id])).rows[0]
    const add = (b, u = tech, o = {}) => send('', b, u, o)
    const mk = async (b, u = tech) => {
      const r = await add(b, u)
      assert.equal(r.status, 200, JSON.stringify(b))
      const x = await g(r)
      return x.id
    }
    assert.equal((await add(fresh(), null)).status, 401)
    for (const bad of [
      [],
      {},
      { ...fresh(), extra: 1 },
      fresh({ work: 'x' }),
      fresh({ work: undefined }),
      fresh({ performed: ' ' }),
      fresh({ tests: 5 }),
      fresh({ result: 'ok' }),
      fresh({ completed: 'yesterday' }),
      fresh({ completed: undefined }),
      fresh({ rating: 6 }),
      fresh({ rating: -1 }),
      fresh({ rating: 2.5 }),
      fresh({ rating: '3' }),
      fresh({ outcome: ' ' }),
      fresh({ provider: 'x' }),
    ])
      assert.equal((await add(bad)).status, 400, JSON.stringify(bad))
    assert.equal((await add(null)).status, 400)
    assert.equal((await add(fresh(), tech, { nokey: true })).status, 400)
    for (const u of [nobody, owner]) assert.equal((await add(fresh(), u)).status, 403)
    assert.equal((await add(fresh(), reader)).status, 403)
    await refuse2(await add(fresh({ work: wB })), 404, 'NOT_FOUND')
    await refuse2(await add(fresh({ work: randomUUID() })), 404, 'NOT_FOUND')
    await refuse2(await add(fresh({ work: wCancelled })), 409, 'WORK_CLOSED')
    // No repair is recorded before the customer's exact approval, nor before the work starts
    await refuse2(await add(fresh({ work: wPending })), 409, 'NOT_AUTHORIZED')
    await refuse2(await add(fresh({ work: wAuthorized })), 409, 'NOT_STARTED')
    assert.equal(
      (
        await q.query('select count(*)::int n from repair_log where work=any($1)', [
          [wPending, wAuthorized],
        ])
      ).rows[0].n,
      0,
    )
    await refuse2(await add(fresh({ provider: pvOff })), 422, 'INVALID_PROVIDER')
    await refuse2(await add(fresh({ provider: randomUUID() })), 422, 'INVALID_PROVIDER')
    await refuse2(
      await add(fresh({ completed: new Date(Date.now() + 3600000).toISOString() })),
      422,
      'INVALID_COMPLETED',
    )
    assert.equal(
      (await q.query('select count(*)::int n from repair_log where work=any($1)', [[wA, wCancelled]]))
        .rows[0].n,
      0,
    )
    // Writing a log.
    const key = randomUUID(),
      full = fresh({
        provider: pv,
        rating: 4,
        outcome: 'Vehicle ran smoothly',
        result: 'fail',
        completed: when(10),
      })
    const r1 = await add(full, tech, { key })
    assert.equal(r1.status, 200)
    assert.equal(r1.headers.get('etag'), '"1"')
    const rec = await g(r1)
    assert.deepEqual([rec.version, rec.state, rec.related], [1, 'fail', [wA]])
    assert.deepEqual(await g(await add(full, tech, { key })), rec)
    await refuse2(await add({ ...full, rating: 5 }, tech, { key }), 409, 'IDEMPOTENCY_CONFLICT')
    const st = await logRow(rec.id)
    assert.deepEqual(
      [st.work, st.technician, st.provider, st.performed, st.result, st.rating, st.outcome],
      [wA, tech.id, pv, 'Replaced the belt', 'fail', 4, 'Vehicle ran smoothly'],
    )
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where action='repair_log_create' and target=$1`,
          [rec.id],
        )
      ).rows[0].n,
      1,
    )
    const bare = await mk(fresh({ work: wDone, result: 'na' }))
    const bareRow = await g(await get(`/${bare}`, tech))
    assert.ok(['provider', 'rating', 'outcome'].every((k) => !(k in bareRow)))
    assert.equal(bareRow.result, 'na')
    const supLog = await mk(fresh({ work: wB, result: 'pass' }), sup)
    assert.equal((await logRow(supLog)).technician, sup.id)
    await mk(fresh({ work: wB }), sup)
    await mk(fresh({ work: wB }), sup)
    // Reading.
    const one = await get(`/${rec.id}`, tech)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    const ob = await g(one)
    assert.deepEqual(Object.keys(ob).sort(), [
      'completed',
      'created_at',
      'id',
      'outcome',
      'performed',
      'provider',
      'rating',
      'result',
      'technician',
      'tests',
      'updated_at',
      'version',
      'work',
    ])
    assert.deepEqual(
      [ob.work, ob.technician, ob.provider, ob.rating, ob.result],
      [wA, tech.id, pv, 4, 'fail'],
    )
    assert.equal(Date.parse(ob.completed), Date.parse(full.completed))
    assert.equal((await g(await get(`/${rec.id}`, sup))).id, rec.id)
    assert.equal((await g(await get(`/${rec.id}`, reader))).id, rec.id)
    assert.equal((await get(`/${rec.id}`)).status, 401)
    assert.equal((await get('/nope', tech)).status, 400)
    for (const u of [nobody, owner]) assert.equal((await get(`/${rec.id}`, u)).status, 403)
    await refuse2(await get(`/${supLog}`, tech), 404, 'NOT_FOUND')
    await refuse2(await get(`/${randomUUID()}`, sup), 404, 'NOT_FOUND')
    // Listing.
    const ids = async (qs, u = sup) => (await g(await get(qs, u))).items.map((i) => i.id)
    assert.deepEqual((await ids(`?work=${wA}`, tech)).sort(), [rec.id])
    assert.deepEqual(await ids(`?work=${wB}`, tech), [])
    assert.deepEqual(await ids(`?provider=${pv}`), [rec.id])
    assert.deepEqual((await ids(`?technician=${tech.id}`)).sort(), [rec.id, bare].sort())
    assert.deepEqual(await ids(`?technician=${randomUUID()}`), [])
    assert.equal((await ids(`?work=${wB}`)).length, 3)
    const walk = async (extra, limit) => {
      const out = []
      let cursor = ''
      for (let n = 0; n < 20; n++) {
        const page = await g(await get(`?limit=${limit}${extra}${cursor}`, sup))
        out.push(...page.items.map((i) => i.id))
        if (!page.next_cursor) break
        cursor = `&cursor=${encodeURIComponent(page.next_cursor)}`
      }
      return out
    }
    const all3 = await walk(`&work=${wB}`, 1)
    assert.equal(new Set(all3).size, 3)
    assert.deepEqual([...all3].sort(), (await ids(`?work=${wB}`)).sort())
    const first = await g(await get(`?limit=1&work=${wB}`, sup))
    assert.equal(
      (await get(`?limit=1&work=${wA}&cursor=${encodeURIComponent(first.next_cursor)}`, sup)).status,
      400,
    )
    for (const qs of [
      '?work=x',
      '?technician=x',
      '?provider=x',
      '?foo=1',
      '?limit=0',
      '?updated_after=x',
      '?cursor=zz',
    ])
      assert.equal((await get(qs, sup)).status, 400, qs)
    assert.equal((await get('')).status, 401)
    for (const u of [nobody, owner]) assert.equal((await get('', u)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from repair_log where work=any($1)', [L.works])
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
