require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('custody release check: what blocks a vehicle from going home', { timeout: 180000 }, async () => {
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
    const rev = await account('staff', [['get_custodies_id_release_check', 'organization']]),
      reader = await account('staff', [['get_custodies_id_release_check', 'organization']]),
      lim = await account('staff', [['get_custodies_id_release_check', 'assigned']]),
      nobody = await account('staff'),
      cust = await account('customer')
    const ops = rev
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
    const base = url.replace('/requests', '/custodies')
    const check = (id, u = rev) =>
      fetch(`${base}/${id}/release-check`, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const g = (r) => r.json()
    const blockersOf = async (id, u = rev) => (await g(await check(id, u))).blockers
    const holdOf = async (j, cleared) =>
      q.query(
        `insert into job_hold(id,request,job,department,reason,next_action,opened,cleared) values($1,$2,$3,$4,'r','n',now(),$5)`,
        [randomUUID(), j.req, j.id, dept, cleared ? new Date() : null],
      )
    const invoiceOf = async (j, state) => {
      const id = randomUUID()
      await q.query(
        `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state) values($1,$2,1,$3,'EGP',0,0,100,$4)`,
        [id, 'I' + id.slice(0, 12), j.id, state],
      )
    }
    const paymentOf = async (j, state) => {
      await q.query(
        `insert into payment(id,request,job,method,amount,currency,payer,received,state) values($1,$2,$3,'cash',100,'EGP','p',now(),$4)`,
        [randomUUID(), j.req, j.id, state],
      )
    }
    const home = async (state = 'held', o = {}) => {
      const j = await job({ coordinator: lim.id, vehicle: await newVehicle(), custody: state, ...o })
      return { j, c: (await q.query('select custody from job where id=$1', [j.id])).rows[0].custody }
    }
    const exceptionOf = async (work, state) => {
      const rep = (
        await q.query('select id from qc_report where work=$1 order by created_at desc limit 1', [work])
      ).rows[0].id
      await q.query(
        `insert into release_exception(id,report,findings,owner,state,accepted) values($1,$2,'f',$3,$4,$5)`,
        [randomUUID(), rep, cust.id, state, state === 'accepted' ? new Date() : null],
      )
    }

    // A clean custody: completed work with a passing report.
    const A = await home()
    await work(A.j, 'completed', [['pass', false, 5]])
    const ra = await check(A.c)
    assert.equal(ra.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await g(ra), { allowed: true, blockers: [], jobs: [A.j.id] })
    // A conditional report with no critical finding also releases.
    const A2 = await home()
    await work(A2.j, 'completed', [['conditional', false, 5]])
    assert.deepEqual((await g(await check(A2.c))).allowed, true)
    // Cancelled work and a job with no work do not block.
    const A3 = await home()
    await work(A3.j, 'cancelled', [])
    assert.deepEqual(await g(await check(A3.c)), { allowed: true, blockers: [], jobs: [A3.j.id] })

    // Custody state
    for (const s of ['pending', 'returned']) {
      const x = await home(s)
      assert.deepEqual(await g(await check(x.c)), {
        allowed: false,
        blockers: ['CUSTODY_NOT_HELD'],
        jobs: [x.j.id],
      })
    }
    // Work and reports
    const W = await home()
    await work(W.j, 'in_progress', [])
    assert.deepEqual(await blockersOf(W.c), ['WORK_OPEN'])
    const M = await home()
    await work(M.j, 'completed', [])
    assert.deepEqual(await blockersOf(M.c), ['QC_MISSING'])
    const F = await home()
    await work(F.j, 'completed', [['fail', true, 5]])
    assert.deepEqual(await blockersOf(F.c), ['QC_FAILED'])
    const F2 = await home()
    await work(F2.j, 'completed', [['pass', true, 5]])
    assert.deepEqual(await blockersOf(F2.c), ['QC_FAILED'])
    // Only the latest report counts, whichever way it went.
    const L1 = await home()
    await work(L1.j, 'completed', [
      ['pass', false, 20],
      ['fail', true, 5],
    ])
    assert.deepEqual(await blockersOf(L1.c), ['QC_FAILED'])
    const L2 = await home()
    await work(L2.j, 'completed', [
      ['fail', true, 20],
      ['pass', false, 5],
    ])
    assert.deepEqual((await g(await check(L2.c))).allowed, true)
    // Release exceptions
    const E1 = await home(),
      e1 = await work(E1.j, 'completed', [['fail', true, 5]])
    await exceptionOf(e1, 'accepted')
    assert.deepEqual((await g(await check(E1.c))).allowed, true)
    const E2 = await home(),
      e2 = await work(E2.j, 'completed', [['fail', true, 5]])
    await exceptionOf(e2, 'pending')
    assert.deepEqual(await blockersOf(E2.c), ['EXCEPTION_PENDING', 'QC_FAILED'])
    const E3 = await home(),
      e3 = await work(E3.j, 'completed', [['fail', true, 5]])
    await exceptionOf(e3, 'declined')
    assert.deepEqual(await blockersOf(E3.c), ['QC_FAILED'])
    // Holds and money
    const H = await home()
    await holdOf(H.j, false)
    assert.deepEqual(await blockersOf(H.c), ['HOLD_OPEN'])
    const H2 = await home()
    await holdOf(H2.j, true)
    assert.equal((await g(await check(H2.c))).allowed, true)
    for (const [state, blocked] of [
      ['draft', true],
      ['issued', true],
      ['settled', false],
      ['superseded', false],
    ]) {
      const B = await home()
      await invoiceOf(B.j, state)
      assert.deepEqual(await blockersOf(B.c), blocked ? ['BALANCE_OPEN'] : [], state)
    }
    const P = await home()
    await paymentOf(P.j, 'pending')
    assert.deepEqual(await blockersOf(P.c), ['BALANCE_OPEN'])
    // Several blockers across several jobs on one custody; ended jobs are ignored.
    const X = await home()
    const X2 = await job({
      coordinator: lim.id,
      vehicle: (await q.query('select vehicle from custody where id=$1', [X.c])).rows[0].vehicle,
    })
    await q.query('update job set custody=$2 where id=$1', [X2.id, X.c])
    const X3 = await job({ coordinator: lim.id, state: 'closed' })
    await q.query('update job set custody=$2 where id=$1', [X3.id, X.c])
    await work(X.j, 'in_progress', [])
    await work(X2, 'completed', [])
    await holdOf(X2, false)
    await work(X3, 'in_progress', [])
    const x = await g(await check(X.c))
    assert.deepEqual(x, {
      allowed: false,
      blockers: ['HOLD_OPEN', 'QC_MISSING', 'WORK_OPEN'],
      jobs: [X.j.id, X2.id].sort(),
    })

    // Access
    assert.equal((await check(A.c, null)).status, 401)
    for (const u of [nobody, cust]) assert.equal((await check(A.c, u)).status, 403)
    assert.equal((await check('nope')).status, 400)
    assert.equal((await check(randomUUID())).status, 404)
    assert.equal((await check(A.c, lim)).status, 200)
    const O = await job({ coordinator: nobody.id, vehicle: await newVehicle(), custody: 'held' })
    const oc = (await q.query('select custody from job where id=$1', [O.id])).rows[0].custody
    assert.equal((await check(oc, lim)).status, 404)
    assert.equal((await check(oc, rev)).status, 200)
    assert.equal((await check(oc, reader)).status, 200)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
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
