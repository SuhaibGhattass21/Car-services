require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('invoice lines: the approved charges an invoice was built from', { timeout: 180000 }, async () => {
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
  const pays = [],
    quotes = []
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
    const fin = await account('staff', [
        ['get_invoice_lines', 'organization'],
        ['get_invoice_lines_id', 'organization'],
      ]),
      lim = await account('staff', [
        ['get_invoice_lines', 'assigned'],
        ['get_invoice_lines_id', 'assigned'],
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
    const base = url.replace('/requests', '/invoice-lines')
    const call = (path, u = fin) =>
      fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const g = (r) => r.json()
    const J = await job({ coordinator: lim.id }),
      JB = await job({ coordinator: nobody.id })
    const invoiceOf = async (j, total) => {
      const id = randomUUID()
      await q.query(
        `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state) values($1,$2,1,$3,'EGP',0,0,$4,'issued')`,
        [id, 'I' + id.slice(0, 12), j.id, total],
      )
      return id
    }
    const I1 = await invoiceOf(J, 900),
      IB = await invoiceOf(JB, 700)
    const W = await work(J, 'completed'),
      WB = await work(JB, 'completed')
    const quote = async (j) => {
      const id = randomUUID()
      quotes.push(id)
      await q.query(
        `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state)
 values($1,$2,$3,1,'repair',$4,now()+interval '1 day','t','EGP',0,0,0,0,0,0,0,0,'accepted')`,
        [id, j.id, 'Q' + id.slice(0, 12), policy],
      )
      return id
    }
    const quoteLine = async (j, w) => {
      const id = randomUUID(),
        qt = await quote(j)
      await q.query(
        `insert into quote_line(id,quote,work,kind,description,qty,unit,cost,selling,discount,fee,total)
 values($1,$2,$3,'labor','Labour',1.5,'h',100,200,0,0,300)`,
        [id, qt, w],
      )
      return id
    }
    const QL = await quoteLine(J, W),
      QLB = await quoteLine(JB, WB)
    const offer = randomUUID(),
      comp = randomUUID()
    await q.query(
      `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,1,'initial',500,0,$3,$4,'accepted')`,
      [offer, J.req, policy, fin.id],
    )
    await q.query(
      `insert into fee_component(id,offer,description,amount) values($1,$2,'Inspection',500)`,
      [comp, offer],
    )
    const line = async (invoice, target, ref, desc, qty, price, discount, total, ago) => {
      const id = randomUUID()
      await q.query(
        `insert into invoice_line(id,invoice,${target},description,qty,price,discount,total,created_at,updated_at)
 values($1,$2,$3,$4,$5,$6,$7,$8,now()-($9::int*interval '1 minute'),now()-($9::int*interval '1 minute'))`,
        [id, invoice, ref, desc, qty, price, discount, total, ago],
      )
      return id
    }
    const l1 = await line(I1, 'quote_line', QL, 'Labour', 1.5, 200, 0, 300, 40),
      l2 = await line(I1, 'component', comp, 'Inspection', 1, 500, 50, 450, 30),
      l3 = await line(I1, 'component', comp, 'Inspection again', 2, 75, 0, 150, 20),
      lB = await line(IB, 'quote_line', QLB, 'Other job', 1, 700, 0, 700, 10)
    const mine = [l1, l2, l3, lB]
    // Other tests share the database, so only our own rows are compared.
    const ids = async (qs, u = fin) => {
      const r = await call(qs, u)
      assert.equal(r.status, 200, qs)
      return (await g(r)).items
        .map((x) => x.id)
        .filter((x) => mine.includes(x))
        .sort()
    }

    assert.equal((await call('', null)).status, 401)
    for (const u of [nobody, cust]) assert.equal((await call('', u)).status, 403)
    for (const qs of [
      '?limit=0',
      '?invoice=x',
      '?quote_line=1',
      '?component=z',
      '?x=1',
      '?cursor=zz',
      '?updated_after=x',
    ])
      assert.equal((await call(qs)).status, 400, qs)
    assert.equal((await call('')).headers.get('cache-control'), 'no-store')
    assert.deepEqual(await ids(''), [...mine].sort())
    assert.deepEqual(await ids('?invoice=' + I1), [l1, l2, l3].sort())
    assert.deepEqual(await ids('?invoice=' + IB), [lB])
    assert.deepEqual(await ids('?quote_line=' + QL), [l1])
    assert.deepEqual(await ids('?component=' + comp), [l2, l3].sort())
    assert.deepEqual(await ids(`?invoice=${I1}&component=${comp}`), [l2, l3].sort())
    assert.deepEqual(await ids(`?invoice=${IB}&component=${comp}`), [])
    assert.deepEqual(await ids('?invoice=' + randomUUID()), [])
    // A limited reader sees only lines of invoices on jobs they reach
    assert.deepEqual(await ids('', lim), [l1, l2, l3].sort())
    assert.deepEqual(await ids('?invoice=' + IB, lim), [])
    // Paging, oldest change first
    const p1 = await g(await call('?invoice=' + I1 + '&limit=2'))
    assert.deepEqual(
      p1.items.map((x) => x.id),
      [l1, l2],
    )
    assert.ok(p1.next_cursor)
    const p2 = await g(await call(`?invoice=${I1}&limit=2&cursor=${p1.next_cursor}`))
    assert.deepEqual([p2.items.map((x) => x.id), p2.next_cursor], [[l3], undefined])
    assert.equal((await call(`?invoice=${IB}&cursor=${p1.next_cursor}`)).status, 400)
    const since = new Date(Date.now() - 25 * 60000).toISOString()
    assert.deepEqual(await ids('?updated_after=' + encodeURIComponent(since)), [l3, lB].sort())

    // Reading one
    const o = await call('/' + l2)
    assert.equal(o.headers.get('etag'), '"1"')
    const one = await g(o)
    assert.deepEqual(
      [
        one.invoice,
        one.component,
        one.quote_line,
        one.description,
        one.qty,
        one.price,
        one.discount,
        one.total,
      ],
      [I1, comp, undefined, 'Inspection', 1, 500, 50, 450],
    )
    assert.ok(one.created_at && one.updated_at)
    const ql = await g(await call('/' + l1, lim))
    assert.deepEqual([ql.quote_line, ql.component, ql.qty, ql.total], [QL, undefined, 1.5, 300])
    assert.equal((await call('/' + lB, lim)).status, 404)
    assert.equal((await call('/' + lB)).status, 200)
    assert.equal((await call('/' + randomUUID())).status, 404)
    assert.equal((await call('/nope')).status, 400)
    assert.equal((await call('/' + l1, null)).status, 401)
    for (const u of [nobody, cust]) assert.equal((await call('/' + l1, u)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from invoice_line where invoice in (select id from invoice where job=any($1))', [
      L.jobs,
    ])
    await run('delete from quote_line where quote=any($1)', [quotes])
    await run('delete from invoice where job=any($1)', [L.jobs])
    await run(
      'delete from fee_component where offer in (select id from fee_offer where request in (select request from job where id=any($1)))',
      [L.jobs],
    )
    await run('delete from fee_offer where request in (select request from job where id=any($1))', [
      L.jobs,
    ])
    await run('delete from quotation where id=any($1)', [quotes])
    const adj = `(select id from adjustment where payment=any($1) or invoice in (select id from invoice where job=any($2)))`
    await run(`delete from approval where target in ${adj}`, [pays, L.jobs])
    await run(`delete from attachment where target in ${adj}`, [pays, L.jobs])
    await run(`delete from adjustment where id in ${adj}`, [pays, L.jobs])
    await run('delete from payment where id=any($1)', [pays])
    await run('delete from task where job=any($1)', [L.jobs])
    await run('delete from release_exception where report=any($1)', [L.qcs])
    await run('delete from work_order where failed_qc=any($1)', [L.qcs])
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
