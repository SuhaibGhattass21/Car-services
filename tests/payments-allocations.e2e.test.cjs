require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('allocations: how verified funds were applied to charges', { timeout: 180000 }, async () => {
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
        ['get_allocations', 'organization'],
        ['get_allocations_id', 'organization'],
      ]),
      lim = await account('staff', [
        ['get_allocations', 'assigned'],
        ['get_allocations_id', 'assigned'],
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
    const base = url.replace('/requests', '/allocations')
    const call = (path, u = fin) =>
      fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const g = (r) => r.json()
    const J = await job({ coordinator: lim.id }),
      JB = await job({ coordinator: nobody.id })
    const payOf = async (j) => {
      const id = randomUUID(),
        proof = randomUUID()
      pays.push(id)
      assets.push(proof)
      await q.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/jpeg',10,'x','clean')`,
        [proof, fin.p, 'ek/' + proof],
      )
      await q.query(
        `insert into payment(id,request,job,method,amount,currency,payer,transaction_ref,proof,received,state,verifier,verified)
 values($1,$2,$3,'instapay',10000,'EGP','acct',$4,$5,now(),'verified',$6,now())`,
        [id, j.req, j.id, 'tx' + id.slice(0, 8), proof, fin.id],
      )
      return id
    }
    const quoteOf = async (j) => {
      const id = randomUUID()
      quotes.push(id)
      await q.query(
        `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state)
 values($1,$2,$3,1,'repair',$4,now()+interval '1 day','t','EGP',0,0,0,0,0,0,0,0,'accepted')`,
        [id, j.id, 'Q' + id.slice(0, 12), policy],
      )
      return id
    }
    const P1 = await payOf(J),
      P2 = await payOf(J),
      PB = await payOf(JB),
      Q1 = await quoteOf(J),
      Q2 = await quoteOf(J),
      QB = await quoteOf(JB)
    // A fee component, and an invoice line that rests on it.
    const offer = randomUUID(),
      comp = randomUUID(),
      inv = randomUUID(),
      line = randomUUID()
    await q.query(
      `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,1,'initial',500,0,$3,$4,'accepted')`,
      [offer, J.req, policy, fin.id],
    )
    await q.query(
      `insert into fee_component(id,offer,description,amount) values($1,$2,'Inspection',500)`,
      [comp, offer],
    )
    await q.query(
      `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state) values($1,$2,1,$3,'EGP',0,0,300,'issued')`,
      [inv, 'I' + inv.slice(0, 12), J.id],
    )
    await q.query(
      `insert into invoice_line(id,invoice,component,description,qty,price,discount,total) values($1,$2,$3,'Inspection',1,300,0,300)`,
      [line, inv, comp],
    )
    const alloc = async (payment, target, amount, ago, extra = {}) => {
      const id = randomUUID()
      await q.query(
        `insert into allocation(id,payment,${target[0]},amount,created_at,updated_at)
 values($1,$2,$3,$4,now()-($5::int*interval '1 minute'),now()-($5::int*interval '1 minute'))`,
        [id, payment, target[1], amount, ago],
      )
      return id
    }
    const a1 = await alloc(P1, ['quote', Q1], 1000, 50),
      a2 = await alloc(P1, ['component', comp], 500, 40),
      a3 = await alloc(P2, ['invoice_line', line], 300, 30),
      a5 = await alloc(P2, ['quote', Q1], 200, 20),
      a4 = await alloc(P2, ['quote', Q2], 200, 25),
      aB = await alloc(PB, ['quote', QB], 700, 10)
    await q.query('update allocation set reversed_by=$2 where id=$1', [a4, a5])
    const mine = [a1, a2, a3, a4, a5, aB]
    // Other tests share the database, so only our own rows are compared.
    const ids = async (qs, u = fin) =>
      (await g(await call(qs, u))).items
        .map((x) => x.id)
        .filter((x) => mine.includes(x))
        .sort()

    assert.equal((await call('', null)).status, 401)
    for (const u of [nobody, cust]) assert.equal((await call('', u)).status, 403)
    for (const qs of [
      '?limit=0',
      '?payment=x',
      '?invoice_line=1',
      '?component=z',
      '?quote=q',
      '?reversed_by=1',
      '?x=1',
      '?cursor=zz',
      '?updated_after=x',
    ])
      assert.equal((await call(qs)).status, 400, qs)
    const r = await call('')
    assert.equal(r.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await ids(''), [...mine].sort())
    assert.deepEqual(await ids('?payment=' + P1), [a1, a2].sort())
    assert.deepEqual(await ids('?payment=' + P2), [a3, a4, a5].sort())
    assert.deepEqual(await ids('?invoice_line=' + line), [a3])
    assert.deepEqual(await ids('?component=' + comp), [a2])
    assert.deepEqual(await ids('?quote=' + Q1), [a1, a5].sort())
    assert.deepEqual(await ids('?quote=' + Q2), [a4])
    assert.deepEqual(await ids('?reversed_by=' + a5), [a4])
    assert.deepEqual(await ids(`?payment=${P2}&quote=${Q1}`), [a5])
    assert.deepEqual(await ids('?quote=' + randomUUID()), [])
    // A limited reader sees only allocations of payments on their own jobs.
    assert.deepEqual(await ids('', lim), [a1, a2, a3, a4, a5].sort())
    assert.deepEqual(await ids('?payment=' + PB, lim), [])
    // Paging, oldest change first
    const p1 = await g(await call('?payment=' + P2 + '&limit=2'))
    assert.equal(p1.items.length, 2)
    assert.ok(p1.next_cursor)
    const p2 = await g(await call(`?payment=${P2}&limit=2&cursor=${p1.next_cursor}`))
    assert.deepEqual([p2.items.length, p2.next_cursor], [1, undefined])
    assert.deepEqual([...p1.items, ...p2.items].map((x) => x.id).sort(), [a3, a4, a5].sort())
    assert.deepEqual(
      p1.items.map((x) => x.id),
      [a3, a4],
    )
    assert.equal((await call(`?payment=${P1}&cursor=${p1.next_cursor}`)).status, 400)
    const since = new Date(Date.now() - 35 * 60000).toISOString()
    assert.deepEqual(await ids('?updated_after=' + encodeURIComponent(since)), [a3, a4, a5, aB].sort())

    // Reading one
    const o = await call('/' + a4)
    assert.equal(o.headers.get('etag'), '"1"')
    const one = await g(o)
    assert.deepEqual(
      [
        one.id,
        one.version,
        one.payment,
        one.quote,
        one.amount,
        one.reversed_by,
        one.component,
        one.invoice_line,
      ],
      [a4, 1, P2, Q2, 200, a5, undefined, undefined],
    )
    assert.ok(one.created_at && one.updated_at)
    const ln = await g(await call('/' + a3, lim))
    assert.deepEqual([ln.invoice_line, ln.amount, ln.reversed_by], [line, 300, undefined])
    assert.equal((await call('/' + aB, lim)).status, 404)
    assert.equal((await call('/' + aB)).status, 200)
    assert.equal((await call('/' + randomUUID())).status, 404)
    assert.equal((await call('/nope')).status, 400)
    assert.equal((await call('/' + a1, null)).status, 401)
    for (const u of [nobody, cust]) assert.equal((await call('/' + a1, u)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from allocation where payment=any($1)', [pays])
    await run('delete from invoice_line where invoice in (select id from invoice where job=any($1))', [
      L.jobs,
    ])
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
