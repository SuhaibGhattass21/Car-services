require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('invoices: issue, revise, summary and receipt', { timeout: 180000 }, async () => {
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
        ['get_invoices', 'organization'],
        ['get_invoices_id', 'organization'],
        ['post_invoices_id_issue', 'organization'],
        ['get_invoices_id_summary', 'organization'],
        ['get_invoices_id_receipt', 'organization'],
      ]),
      lim = await account('staff', [
        ['get_invoices', 'assigned'],
        ['get_invoices_id', 'assigned'],
        ['post_invoices_id_issue', 'assigned'],
        ['get_invoices_id_summary', 'assigned'],
        ['get_invoices_id_receipt', 'assigned'],
      ]),
      nobody = await account('staff'),
      cust = await account('customer'),
      cust2 = await account('customer')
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
    const base = url.replace('/requests', '/invoices')
    const call = (path, u = fin, o = {}) => {
      if (o.key) keys.push(o.key)
      return fetch(base + path, {
        method: o.method ?? 'GET',
        headers: {
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.key ? { 'idempotency-key': o.key } : {}),
          ...(o.match ? { 'if-match': '"' + o.match + '"' } : {}),
        },
      })
    }
    const g = (r) => r.json()
    const code = async (r) => (await g(r)).code
    const issue = (id, u, match, key = randomUUID()) =>
      call('/' + id + '/issue', u, { method: 'POST', key, match })
    const J = await job({ coordinator: lim.id }),
      JB = await job({ coordinator: nobody.id })
    // The owner is the job's customer; the request may have been opened by anyone, staff included.
    await q.query('update job set owner=$2 where id=$1', [J.id, cust.id])
    await q.query('update job set owner=$2 where id=$1', [JB.id, cust2.id])
    const offer = randomUUID(),
      comp1 = randomUUID(),
      comp2 = randomUUID()
    await q.query(
      `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,1,'initial',900,0,$3,$4,'accepted')`,
      [offer, J.req, policy, fin.id],
    )
    for (const [c, amount] of [
      [comp1, 300],
      [comp2, 600],
    ])
      await q.query(`insert into fee_component(id,offer,description,amount) values($1,$2,'Fee',$3)`, [
        c,
        offer,
        amount,
      ])
    let n = 0
    const inv = async (job, state, total, o = {}) => {
      const id = randomUUID()
      await q.query(
        `insert into invoice(id,ref,revision,job,previous,currency,discount,taxes,total,state,issued,created_at,updated_at)
 values($1,$2,1,$3,$4,'EGP',$5,$6,$7,$8,$9,now()-($10::int*interval '1 minute'),now()-($10::int*interval '1 minute'))`,
        [
          id,
          'I' + id.slice(0, 12),
          job.id,
          o.previous ?? null,
          o.discount ?? 0,
          o.taxes ?? 0,
          total,
          state,
          state === 'issued' ? new Date() : null,
          100 - ++n,
        ],
      )
      return id
    }
    const line = async (invoice, component, total, description = 'Line') => {
      const id = randomUUID()
      await q.query(
        `insert into invoice_line(id,invoice,component,description,qty,price,discount,total) values($1,$2,$3,$4,1,$5,0,$5)`,
        [id, invoice, component, description, total],
      )
      return id
    }
    const payment = async (job, state) => {
      const id = randomUUID()
      pays.push(id)
      await q.query(
        `insert into payment(id,request,job,method,amount,currency,payer,received,state,verifier,verified)
 values($1,$2,$3,'cash','100000','EGP','c',now(),$4,$5,$6)`,
        [
          id,
          job.req,
          job.id,
          state,
          state === 'verified' ? fin.id : null,
          state === 'verified' ? new Date() : null,
        ],
      )
      return id
    }
    const alloc = async (pay, target, ref, amount, reversedBy = null) => {
      const id = randomUUID()
      await q.query(`insert into allocation(id,payment,${target},amount) values($1,$2,$3,$4)`, [
        id,
        pay,
        ref,
        amount,
      ])
      return id
    }
    // d1: 900 on J, two lines. d2: 100 on JB, fully paid in advance.
    const d1 = await inv(J, 'draft', 900)
    const lA = await line(d1, comp1, 300, 'Line A'),
      lB = await line(d1, comp2, 600, 'Line B')
    const P1 = await payment(J, 'verified'),
      P2 = await payment(J, 'pending'),
      P3 = await payment(JB, 'verified')
    await alloc(P1, 'invoice_line', lA, 300)
    await alloc(P1, 'component', comp2, 200)
    await alloc(P2, 'invoice_line', lB, 50) // pending money does not count
    const rev = await alloc(P1, 'invoice_line', lB, 40) // reversed money does not count
    await q.query('update allocation set reversed_by=$2 where id=$1', [
      rev,
      await alloc(P2, 'invoice_line', lB, 40),
    ])
    // The reversal itself is a plain allocation; take it out of the count too.
    const d2 = await inv(JB, 'draft', 100)
    const lC = await line(d2, comp1, 100, 'Line C')
    await alloc(P3, 'invoice_line', lC, 100)
    const d3 = await inv(J, 'draft', 50) // no lines
    const d4 = await inv(J, 'draft', 999) // lines do not add up
    await line(d4, comp1, 100)
    const d5 = await inv(J, 'draft', 100)
    await line(d5, comp1, 100)
    const mine = [d1, d2, d3, d4, d5]
    const ids = async (qs, u = fin) => {
      const r = await call(qs, u)
      assert.equal(r.status, 200, qs)
      return (await g(r)).items
        .map((x) => x.id)
        .filter((x) => mine.includes(x))
        .sort()
    }
    const refuse = async (id, status, c, u = fin, match = 1) => {
      const r = await issue(id, u, match)
      assert.equal(r.status, status, c)
      assert.equal(await code(r), c)
    }

    // Access
    assert.equal((await call('', null)).status, 401)
    for (const u of [nobody, cust]) {
      assert.equal((await call('', u)).status, 403)
      assert.equal((await call('/' + d1, u)).status, 403)
      assert.equal((await issue(d1, u, 1)).status, 403)
    }
    for (const p of ['/summary', '/receipt']) {
      assert.equal((await call('/' + d1 + p, null)).status, 401)
      assert.equal((await call('/' + d1 + p, nobody)).status, 403)
    }
    for (const qs of [
      '?limit=0',
      '?job=x',
      '?previous=1',
      '?state=open',
      '?x=1',
      '?cursor=zz',
      '?updated_after=x',
    ])
      assert.equal((await call(qs)).status, 400, qs)
    // Reading
    assert.equal((await call('')).headers.get('cache-control'), 'no-store')
    assert.deepEqual(await ids(''), [...mine].sort())
    assert.deepEqual(await ids('?job=' + JB.id), [d2])
    assert.deepEqual(await ids(`?job=${J.id}&state=draft`), [d1, d3, d4, d5].sort())
    assert.deepEqual(await ids('?state=issued&job=' + J.id), [])
    assert.deepEqual(await ids('?previous=' + d1), [])
    assert.deepEqual(await ids('', lim), [d1, d3, d4, d5].sort())
    const o = await call('/' + d1)
    assert.equal(o.headers.get('etag'), '"1"')
    const one = await g(o)
    assert.deepEqual(
      [one.job, one.state, one.total, one.revision, one.currency, one.issued, one.previous],
      [J.id, 'draft', 900, 1, 'EGP', undefined, undefined],
    )
    assert.equal((await call('/' + d2, lim)).status, 404)
    assert.equal((await call('/' + randomUUID())).status, 404)
    assert.equal((await call('/nope')).status, 400)
    const pg = await g(await call(`?job=${J.id}&limit=2`))
    assert.equal(pg.items.length, 2)
    assert.ok(pg.next_cursor)
    assert.equal((await call(`?job=${JB.id}&cursor=${pg.next_cursor}`)).status, 400)

    // Issuing: refusals
    for (const [match, key] of [
      [undefined, 'k'],
      [1, undefined],
    ])
      assert.equal((await call('/' + d1 + '/issue', fin, { method: 'POST', key, match })).status, 400)
    assert.equal((await issue('nope', fin, 1)).status, 400)
    assert.equal((await issue(randomUUID(), fin, 1)).status, 404)
    await refuse(d2, 404, 'NOT_FOUND', lim)
    await refuse(d1, 412, 'STALE_VERSION', fin, 9)
    await refuse(d3, 422, 'NO_LINES')
    await refuse(d4, 422, 'TOTAL_MISMATCH')
    // Issuing d1 deducts the verified money applied to its lines: 300 direct + 200 by component
    const key = randomUUID()
    const i1 = await issue(d1, lim, 1, key)
    assert.equal(i1.status, 200)
    assert.equal(i1.headers.get('etag'), '"2"')
    const r1 = await g(i1)
    assert.deepEqual([r1.id, r1.version, r1.state, r1.related], [d1, 2, 'issued', [J.id]])
    assert.equal((await g(await issue(d1, lim, 1, key))).version, 2) // replay
    const after = await g(await call('/' + d1))
    assert.deepEqual([after.state, after.version, !!after.issued], ['issued', 2, true])
    await refuse(d1, 409, 'NOT_DRAFT', fin, 2)
    // One bill per job: d5 needs to name the invoice it replaces
    await refuse(d5, 409, 'ISSUED_EXISTS')
    await q.query('update invoice set previous=$2 where id=$1', [d5, d2]) // another job's invoice
    await refuse(d5, 422, 'PREVIOUS_INVALID', fin, 1)
    await q.query('update invoice set previous=$2 where id=$1', [d5, d3]) // a draft
    await refuse(d5, 422, 'PREVIOUS_INVALID', fin, 1)
    await q.query('update invoice set previous=$2 where id=$1', [d5, d1])
    const i5 = await issue(d5, fin, 1)
    assert.equal(i5.status, 200)
    const r5 = await g(i5)
    assert.deepEqual([r5.state, r5.related], ['issued', [J.id, d1]])
    const old = await g(await call('/' + d1))
    assert.deepEqual([old.state, old.version], ['superseded', 3])
    assert.deepEqual(await ids('?previous=' + d1), [d5])
    assert.deepEqual(await ids(`?job=${J.id}&state=superseded`), [d1])
    // A fully paid invoice settles on issue
    const i2 = await g(await issue(d2, fin, 1))
    assert.equal(i2.state, 'settled')
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where action='invoice_issue' and target=any($1)`,
          [[d1, d2, d5]],
        )
      ).rows[0].n,
      3,
    )

    // Summary: the revision d5 carries only its own lines and nothing is applied to them yet
    const s5 = await g(await call('/' + d5 + '/summary', cust))
    assert.deepEqual(
      [s5.id, s5.job, s5.state, s5.total, s5.paid, s5.outstanding, s5.lines.length, s5.version],
      [d5, J.id, 'issued', 100, 0, 100, 1, undefined],
    )
    assert.ok(s5.ref && s5.issued && s5.currency === 'EGP')
    // d1's summary keeps its history for the customer; money counts from what is allocated to its lines
    const s1 = await g(await call('/' + d1 + '/summary', cust))
    assert.deepEqual([s1.state, s1.total, s1.paid, s1.outstanding], ['superseded', 900, 500, 400])
    assert.deepEqual(s1.lines.map((x) => [x.description, x.total]).sort(), [
      ['Line A', 300],
      ['Line B', 600],
    ])
    assert.equal((await g(await call('/' + d1 + '/summary', fin))).paid, 500)
    // Receipt: verified money only
    const rc = await g(await call('/' + d1 + '/receipt', cust))
    assert.deepEqual([rc.id, rc.revision, rc.total, rc.currency], [d1, 1, 900, 'EGP'])
    assert.ok(rc.ref)
    assert.deepEqual(
      rc.payments.map((x) => [x.payment, x.method, x.amount]),
      [[P1, 'cash', 500]],
    )
    assert.ok(rc.payments[0].verified)
    assert.deepEqual(
      (await g(await call('/' + d2 + '/receipt', fin))).payments.map((x) => x.amount),
      [100],
    )
    // Customers only reach their own issued invoices
    assert.equal((await call('/' + d2 + '/summary', cust)).status, 404)
    assert.equal((await call('/' + d2 + '/summary', cust2)).status, 200)
    assert.equal((await call('/' + d1 + '/summary', cust2)).status, 404)
    assert.equal((await call('/' + d1 + '/receipt', cust2)).status, 404)
    assert.equal((await call('/' + d3 + '/summary', cust)).status, 404) // a draft is not shown
    assert.equal((await call('/' + d3 + '/receipt', cust)).status, 404)
    assert.equal((await call('/' + d3 + '/summary', fin)).status, 200)
    assert.equal((await call('/' + d2 + '/summary', lim)).status, 404)
    assert.equal((await call('/nope/summary', cust)).status, 400)
    assert.equal((await call('/' + randomUUID() + '/receipt', fin)).status, 404)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from allocation where payment=any($1)', [pays])
    await run('delete from invoice where previous is not null AND job=any($1)', [L.jobs])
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
