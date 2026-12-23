require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('qc items: the result for each criterion of an inspection', { timeout: 180000 }, async () => {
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
        ['get_qc_items', 'organization'],
        ['get_qc_items_id', 'organization'],
      ]),
      lim = await account('staff', [
        ['get_qc_items', 'assigned'],
        ['get_qc_items_id', 'assigned'],
      ]),
      reader = await account('staff', [
        ['get_qc_items', 'organization'],
        ['get_qc_items_id', 'organization'],
      ]),
      nobody = await account('staff'),
      cust = await account('customer')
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
    const base = url.replace('/requests', '/qc-items')
    const get = (path, u = ops) =>
      fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const g = (r) => r.json()
    const J = await job({ coordinator: lim.id }),
      JB = await job({ coordinator: nobody.id })
    const w1 = await work(J, 'completed', [
        ['pass', false, 30],
        ['fail', true, 20],
      ]),
      wB = await work(JB, 'completed', [['pass', false, 10]])
    const reportsOf = async (w) =>
      (await q.query('select id from qc_report where work=$1 order by created_at', [w])).rows.map(
        (r) => r.id,
      )
    const [rp1, rp2] = await reportsOf(w1),
      [rpB] = await reportsOf(wB)
    const ques = []
    for (const code of ['a', 'b', 'c']) {
      const id = randomUUID()
      ques.push(id)
      await q.query(
        `insert into question(id,template,code,position,label_en,label_ar,kind,required,critical) values($1,$2,$3,$4,'x','x','boolean',false,false)`,
        [id, L.templates[2], code, ques.length],
      )
    }
    const [qa, qb, qc] = ques
    const itemOf = async (report, criterion, result, critical, ago, o = {}) => {
      const id = randomUUID()
      await q.query(
        `insert into qc_item(id,report,criterion,result,critical,note,corrective,created_at,updated_at)
 values($1,$2,$3,$4,$5,$6,$7,now()-($8::int*interval '1 minute'),now()-($8::int*interval '1 minute'))`,
        [id, report, criterion, result, critical, o.note ?? null, o.corrective ?? null, ago],
      )
      return id
    }
    const i1 = await itemOf(rp1, qa, 'pass', true, 50, { note: 'Fine' }),
      i2 = await itemOf(rp1, qb, 'na', false, 40),
      i3 = await itemOf(rp2, qa, 'fail', true, 30, { corrective: 'Redo it' }),
      i4 = await itemOf(rp2, qc, 'pass', false, 20),
      iB = await itemOf(rpB, qa, 'pass', true, 10)
    const mine = [i1, i2, i3, i4, iB]
    // Other tests share the database, so only our own rows are compared.
    const ids = async (qs, u = ops) =>
      (await g(await get(qs, u))).items.map((x) => x.id).filter((x) => mine.includes(x))

    // Access and validation
    assert.equal((await get('', null)).status, 401)
    for (const u of [nobody, cust]) assert.equal((await get('', u)).status, 403)
    for (const qs of ['?limit=0', '?report=x', '?criterion=1', '?x=1', '?cursor=zz', '?updated_after=x'])
      assert.equal((await get(qs)).status, 400, qs)
    assert.equal((await get('/nope')).status, 400)

    // Listing
    const r = await get('')
    assert.equal(r.headers.get('cache-control'), 'no-store')
    assert.deepEqual(
      (await g(r)).items.map((x) => x.id).filter((x) => mine.includes(x)),
      [i1, i2, i3, i4, iB],
    )
    assert.deepEqual(await ids('?report=' + rp1), [i1, i2])
    assert.deepEqual(await ids('?report=' + rp2), [i3, i4])
    assert.deepEqual(await ids('?criterion=' + qa), [i1, i3, iB])
    assert.deepEqual(await ids(`?report=${rp2}&criterion=${qa}`), [i3])
    assert.deepEqual(await ids('?report=' + randomUUID()), [])
    // A limited reader sees only the items of reports on their own jobs.
    assert.deepEqual(await ids('', lim), [i1, i2, i3, i4])
    assert.deepEqual(await ids('?report=' + rpB, lim), [])
    assert.deepEqual(await ids('', reader), [i1, i2, i3, i4, iB])
    const p1 = await g(await get('?criterion=' + qa + '&limit=2'))
    assert.deepEqual(
      p1.items.map((x) => x.id),
      [i1, i3],
    )
    assert.ok(p1.next_cursor)
    const p2 = await g(await get(`?criterion=${qa}&limit=2&cursor=${p1.next_cursor}`))
    assert.deepEqual([p2.items.map((x) => x.id), p2.next_cursor], [[iB], undefined])
    assert.equal((await get(`?report=${rp1}&cursor=${p1.next_cursor}`)).status, 400)
    const since = new Date(Date.now() - 35 * 60000).toISOString()
    assert.deepEqual(await ids('?updated_after=' + encodeURIComponent(since)), [i3, i4, iB])

    // Reading one
    const o1 = await get('/' + i3)
    assert.equal(o1.headers.get('etag'), '"1"')
    const one = await g(o1)
    assert.deepEqual(
      [
        one.id,
        one.version,
        one.report,
        one.criterion,
        one.result,
        one.critical,
        one.corrective,
        one.note,
      ],
      [i3, 1, rp2, qa, 'fail', true, 'Redo it', undefined],
    )
    assert.ok(one.created_at && one.updated_at)
    const withNote = await g(await get('/' + i1, lim))
    assert.deepEqual([withNote.note, withNote.corrective, withNote.result], ['Fine', undefined, 'pass'])
    assert.equal((await get('/' + iB, lim)).status, 404)
    assert.equal((await get('/' + iB)).status, 200)
    assert.equal((await get('/' + randomUUID())).status, 404)
    for (const u of [nobody, cust]) assert.equal((await get('/' + i1, u)).status, 403)
    assert.equal((await get('/' + i1, null)).status, 401)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from qc_item where report=any($1)', [L.qcs])
    await run('delete from question where template=any($1)', [L.templates])
    await run('delete from release_exception where report=any($1)', [L.qcs])
    await run('delete from invoice where job=any($1)', [L.jobs])
    await run('delete from payment where job=any($1)', [L.jobs])
    await run('delete from job_hold where job=any($1)', [L.jobs])
    await run('delete from attachment where target in (select id from qc_report where work=any($1))', [
      L.works,
    ])
    await run('delete from qc_item where report in (select id from qc_report where work=any($1))', [
      L.works,
    ])
    await run('delete from qc_report where work=any($1)', [L.works])
    await run('delete from repair_log where work=any($1)', [L.works])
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
    await run('delete from question where template=any($1)', [L.templates])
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
