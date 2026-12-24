require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('purchase lines: balances and the movements that change them', { timeout: 180000 }, async () => {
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
    resources = [],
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
  const pids = [],
    qts = []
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
    const proc = await account('staff', [
        ['get_purchase_lines', 'organization'],
        ['get_purchase_lines_id', 'organization'],
        ['get_purchase_lines_id_balance', 'organization'],
        ['post_purchase_lines_id_movements', 'organization'],
      ]),
      lim = await account('staff', [
        ['get_purchase_lines', 'assigned'],
        ['get_purchase_lines_id', 'assigned'],
        ['get_purchase_lines_id_balance', 'assigned'],
        ['post_purchase_lines_id_movements', 'assigned'],
      ]),
      dep = await account('staff', [
        ['get_purchase_lines', 'department'],
        ['get_purchase_lines_id', 'department'],
      ]),
      nobody = await account('staff'),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/requests',
      pbase = url.replace('/requests', '/purchase-lines')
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
    const base = url.replace('/requests', '/jobs')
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
    const call = (method, path, b, u, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(pbase + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(method === 'POST' && !o.nokey ? { 'idempotency-key': key } : {}),
        },
        body: b === undefined ? undefined : JSON.stringify(b),
      })
    }
    const g = (r) => r.json()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      deptB,
      tag + 'b',
    ])
    const prov = randomUUID()
    providers.push(prov)
    await q.query(
      `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'S','supplier',false,'+201000000001','a','[]','[]',true)`,
      [prov],
    )
    const J = await job({ coordinator: lim.id }),
      JB = await job({ coordinator: nobody.id })
    const w1 = await work(J, 'authorized'),
      w2 = await work(J, 'authorized'),
      wB = await work(JB, 'authorized')
    const quote = async (jobId) => {
      const id = randomUUID()
      qts.push(id)
      await q.query(
        `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state)
 values($1,$2,$3,1,'roadside',$4,now()+interval '1 day','T','EGP',1000,100,0.1,50,200,0,5000,0,'accepted')`,
        [id, jobId, 'QT-' + tag + qts.length, policy],
      )
      return id
    }
    const qline = async (qid, w, qty) => {
      const id = randomUUID()
      await q.query(
        `insert into quote_line(id,quote,work,kind,description,qty,unit,cost,selling,discount,fee,total) values($1,$2,$3,'part','Pads',$4,'set',100,200,0,0,800)`,
        [id, qid, w, qty],
      )
      return id
    }
    const QJ = await quote(J.id),
      QB = await quote(JB.id)
    const qlA = await qline(QJ, w1, 5),
      qlB = await qline(QJ, w2, 3),
      qlX = await qline(QB, wB, 5)
    const purchase = async (o) => {
      const id = randomUUID()
      pids.push(id)
      await q.query(
        `insert into purchase(id,ref,kind,job,department,provider,location,terms,total,revision,state) values($1,$2,$3,$4,$5,$6,'l','t',100,1,$7)`,
        [
          id,
          'PO-' + tag + pids.length,
          o.kind,
          o.job ?? null,
          o.department ?? null,
          prov,
          o.state ?? 'ordered',
        ],
      )
      const lines = []
      for (const [qty, ql] of o.lines) {
        const lid = randomUUID()
        await q.query(
          `insert into purchase_line(id,purchase,quote_line,description,qty,unit,cost) values($1,$2,$3,'Pads',$4,'set',100)`,
          [lid, id, ql ?? null, qty],
        )
        lines.push(lid)
      }
      return { id, lines }
    }
    const PJ = await purchase({
        kind: 'job',
        job: J.id,
        lines: [
          [4, qlA],
          [2, qlB],
        ],
      }),
      PB = await purchase({ kind: 'job', job: JB.id, lines: [[1, qlX]] }),
      PI = await purchase({ kind: 'internal', department: dept, lines: [[3]] }),
      PIB = await purchase({ kind: 'internal', department: deptB, lines: [[3]] }),
      PA = await purchase({ kind: 'job', job: J.id, state: 'approved', lines: [[1, qlB]] }),
      PX = await purchase({ kind: 'job', job: J.id, state: 'closed', lines: [[1, qlB]] })
    const [pl1, pl2] = PJ.lines,
      [plB] = PB.lines,
      [plI] = PI.lines,
      [plIB] = PIB.lines,
      [plA] = PA.lines,
      [plX] = PX.lines
    const ids = async (qs, u = proc) =>
      (await g(await call('GET', qs, undefined, u))).items.map((x) => x.id).sort()

    // Reading
    assert.equal((await call('GET', '', undefined, null)).status, 401)
    for (const u of [nobody, cust]) assert.equal((await call('GET', '', undefined, u)).status, 403)
    for (const qs of ['?limit=0', '?purchase=x', '?quote_line=1', '?x=1', '?cursor=zz'])
      assert.equal((await call('GET', qs, undefined, proc)).status, 400, qs)
    assert.deepEqual(await ids('?purchase=' + PJ.id), [pl1, pl2].sort())
    assert.deepEqual(await ids('?quote_line=' + qlA), [pl1])
    assert.deepEqual(await ids('?purchase=' + PI.id), [plI])
    assert.deepEqual(await ids('?purchase=' + PJ.id, lim), [pl1, pl2].sort())
    assert.deepEqual(await ids('?purchase=' + PB.id, lim), [])
    assert.deepEqual(await ids('?purchase=' + PI.id, lim), [])
    assert.deepEqual(await ids('?purchase=' + PI.id, dep), [plI])
    assert.deepEqual(await ids('?purchase=' + PIB.id, dep), [])
    const p1 = await g(await call('GET', `?purchase=${PJ.id}&limit=1`, undefined, proc))
    assert.ok(p1.next_cursor)
    const p2 = await g(
      await call('GET', `?purchase=${PJ.id}&limit=1&cursor=${p1.next_cursor}`, undefined, proc),
    )
    assert.deepEqual([p2.items.length, p2.next_cursor], [1, undefined])
    assert.equal(
      (await call('GET', `?purchase=${PB.id}&cursor=${p1.next_cursor}`, undefined, proc)).status,
      400,
    )
    const one = await g(await call('GET', '/' + pl1, undefined, proc))
    assert.deepEqual(
      [one.id, one.version, one.purchase, one.quote_line, one.description, one.qty, one.unit, one.cost],
      [pl1, 1, PJ.id, qlA, 'Pads', 4, 'set', 100],
    )
    assert.ok(one.created_at && one.updated_at)
    assert.equal((await g(await call('GET', '/' + plI, undefined, proc))).quote_line, undefined)
    for (const [id, u] of [
      [plB, lim],
      [plI, lim],
      [plIB, dep],
      [randomUUID(), proc],
    ])
      assert.equal((await call('GET', '/' + id, undefined, u)).status, 404)
    assert.equal((await call('GET', '/nope', undefined, proc)).status, 400)
    for (const u of [nobody, cust])
      assert.equal((await call('GET', '/' + pl1, undefined, u)).status, 403)
    const bal = (id, u = proc) => call('GET', `/${id}/balance`, undefined, u)
    assert.deepEqual(await g(await bal(pl1)), { received: 0, issued: 0, returned: 0, available: 0 })
    assert.equal((await bal(plB, lim)).status, 404)
    assert.equal((await bal('nope')).status, 400)
    assert.equal((await bal(pl1, null)).status, 401)
    for (const u of [nobody, cust, dep]) assert.equal((await bal(pl1, u)).status, 403)

    // Movements
    const post = (id, b, u = proc, o = {}) => call('POST', `/${id}/movements`, b, u, o)
    const mv = (o = {}) => ({ kind: 'receive', qty: 2, source: 'Supplier', destination: 'Store', ...o })
    const row = async (id) => (await q.query('select * from movement where id=$1', [id])).rows[0]
    const state = async (id) =>
      (await q.query('select state,version from purchase where id=$1', [id])).rows[0]
    assert.equal((await post(pl1, mv(), null)).status, 401)
    for (const bad of [
      undefined,
      [],
      {},
      { ...mv(), extra: 1 },
      mv({ kind: 'x' }),
      mv({ qty: 0 }),
      mv({ qty: 1.00001 }),
      mv({ qty: '1' }),
      mv({ source: '' }),
      mv({ destination: ' ' }),
      mv({ work: w1 }),
      mv({ original: randomUUID() }),
      mv({ kind: 'issue', work: 'x' }),
      mv({ kind: 'issue', original: randomUUID() }),
      mv({ kind: 'return' }),
      mv({ kind: 'replacement' }),
      mv({ kind: 'reverse_issue', original: randomUUID() }),
      mv({ kind: 'reverse_issue', reason: 'x' }),
      mv({ evidence: 'x' }),
      mv({ evidence: ['x'] }),
    ])
      assert.equal((await post(pl1, bad)).status, 400, JSON.stringify(bad))
    assert.equal((await post('nope', mv())).status, 400)
    assert.equal((await post(pl1, mv(), proc, { nokey: true })).status, 400)
    for (const u of [nobody, cust, dep]) assert.equal((await post(pl1, mv(), u)).status, 403)
    await refuse2(await post(plB, mv(), lim), 404, 'NOT_FOUND')
    await refuse2(await post(randomUUID(), mv()), 404, 'NOT_FOUND')
    for (const l of [plA, plX]) await refuse2(await post(l, mv()), 409, 'PURCHASE_NOT_ACTIVE')
    assert.equal(
      (await q.query('select count(*)::int n from movement where line=$1', [pl1])).rows[0].n,
      0,
    )
    // Receipts
    const key = randomUUID()
    const r1 = await post(pl1, mv({ evidence: [randomUUID()] }), proc, { key })
    assert.equal(r1.status, 200)
    const m1 = await g(r1)
    assert.deepEqual([m1.version, m1.state, m1.related], [1, 'receive', [pl1, PJ.id]])
    assert.deepEqual(
      await g(
        await post(
          pl1,
          mv({
            evidence: (await q.query('select after_data from audit_event where target=$1', [m1.id]))
              .rows[0].after_data.evidence,
          }),
          proc,
          { key },
        ),
      ),
      m1,
    )
    await refuse2(await post(pl1, mv({ qty: 3 }), proc, { key }), 409, 'IDEMPOTENCY_CONFLICT')
    const rm = await row(m1.id)
    assert.deepEqual(
      [
        rm.line,
        rm.work,
        rm.kind,
        String(rm.qty),
        rm.source,
        rm.destination,
        rm.receiver,
        rm.reason,
        rm.original,
      ],
      [pl1, null, 'receive', '2.0000', 'Supplier', 'Store', proc.id, null, null],
    )
    assert.equal((await state(PJ.id)).state, 'partial')
    await refuse2(await post(pl1, mv({ qty: 2.0001 })), 409, 'QTY_EXCEEDS_ORDER')
    // The other line is still open, so the purchase stays partial until it is received too.
    const m2 = await g(await post(pl1, mv({ qty: 2 })))
    assert.equal((await state(PJ.id)).state, 'partial')
    assert.equal((await post(pl2, mv({ qty: 2 }), lim)).status, 200)
    assert.deepEqual(await state(PJ.id), { state: 'received', version: 3 })
    await refuse2(await post(pl1, mv({ qty: 0.0001 })), 409, 'QTY_EXCEEDS_ORDER')
    assert.deepEqual(await g(await bal(pl1)), { received: 4, issued: 0, returned: 0, available: 4 })
    // Issues go to the approved work and never below zero
    const issue = (o = {}) =>
      mv({ kind: 'issue', qty: 1, work: w1, source: 'Store', destination: 'Bay', ...o })
    await refuse2(await post(pl1, issue({ work: undefined })), 422, 'INVALID_WORK')
    for (const w of [w2, wB, randomUUID()])
      await refuse2(await post(pl1, issue({ work: w })), 422, 'INVALID_WORK')
    await q.query(`update work_order set state='cancelled' where id=$1`, [w1])
    await refuse2(await post(pl1, issue()), 409, 'WORK_CLOSED')
    await q.query(`update work_order set state='authorized' where id=$1`, [w1])
    const i1 = await g(await post(pl1, issue()))
    const i2 = await g(await post(pl1, issue({ qty: 3 })))
    assert.equal((await row(i1.id)).work, w1)
    await refuse2(await post(pl1, issue({ qty: 0.0001 })), 409, 'INSUFFICIENT_BALANCE')
    assert.deepEqual(await g(await bal(pl1)), { received: 4, issued: 4, returned: 0, available: 0 })
    // Reversing an issue gives the quantity back, up to what the issue left
    const rev = (o = {}) =>
      mv({
        kind: 'reverse_issue',
        qty: 1,
        original: i2.id,
        reason: 'Wrong part',
        source: 'Bay',
        destination: 'Store',
        ...o,
      })
    for (const o of [m1.id, i1.related[1], randomUUID()])
      await refuse2(await post(pl1, rev({ original: o })), 422, 'INVALID_ORIGINAL')
    await refuse2(await post(pl2, rev()), 422, 'INVALID_ORIGINAL')
    await refuse2(await post(pl1, rev({ qty: 3.0001 })), 409, 'QTY_EXCEEDS_ORIGINAL')
    const rv = await g(await post(pl1, rev()))
    const rr = await row(rv.id)
    assert.deepEqual(
      [rr.kind, rr.original, rr.work, rr.reason],
      ['reverse_issue', i2.id, w1, 'Wrong part'],
    )
    await refuse2(await post(pl1, rev({ qty: 2.0001 })), 409, 'QTY_EXCEEDS_ORIGINAL')
    assert.deepEqual(await g(await bal(pl1)), { received: 4, issued: 3, returned: 0, available: 1 })
    // Supplier returns, then a replacement answers the return
    const ret = (o = {}) =>
      mv({ kind: 'return', qty: 1, reason: 'Defective', source: 'Store', destination: 'Supplier', ...o })
    await refuse2(await post(pl1, ret({ qty: 1.0001 })), 409, 'INSUFFICIENT_BALANCE')
    const rt = await g(await post(pl1, ret()))
    assert.deepEqual(await g(await bal(pl1)), { received: 4, issued: 3, returned: 1, available: 0 })
    await refuse2(await post(pl1, issue({ qty: 0.0001 })), 409, 'INSUFFICIENT_BALANCE')
    const rep = (o = {}) =>
      mv({
        kind: 'replacement',
        qty: 1,
        original: rt.id,
        source: 'Supplier',
        destination: 'Store',
        ...o,
      })
    await refuse2(await post(pl1, rep({ original: i1.id })), 422, 'INVALID_ORIGINAL')
    await refuse2(await post(pl1, rep({ qty: 1.0001 })), 409, 'QTY_EXCEEDS_ORIGINAL')
    assert.equal((await post(pl1, rep())).status, 200)
    await refuse2(await post(pl1, rep({ qty: 0.0001 })), 409, 'QTY_EXCEEDS_ORIGINAL')
    assert.deepEqual(await g(await bal(pl1)), { received: 5, issued: 3, returned: 1, available: 1 })
    assert.equal((await post(pl1, issue({ qty: 1 }))).status, 200)
    assert.deepEqual(await g(await bal(pl1)), { received: 5, issued: 4, returned: 1, available: 0 })
    assert.equal((await bal(pl1, lim)).status, 200)
    // Company purchases are never issued to a work order
    assert.equal((await post(plI, mv({ qty: 3 }))).status, 200)
    assert.equal((await state(PI.id)).state, 'received')
    await refuse2(await post(plI, issue()), 422, 'INVALID_WORK')
    assert.equal((await post(plI, issue({ work: undefined }))).status, 200)
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where action='purchase_line_movement' and target=$1`,
          [m1.id],
        )
      ).rows[0].n,
      1,
    )
    // Concurrent issues never take out more than was received: six at once against two units on the shelf
    const before = await g(await bal(pl2))
    assert.deepEqual(before, { received: 2, issued: 0, returned: 0, available: 2 })
    const burst = await Promise.all(
      Array.from({ length: 6 }, () =>
        post(pl2, mv({ kind: 'issue', qty: 1, work: w2, source: 'Store', destination: 'Bay' })),
      ),
    )
    const outcomes = await Promise.all(burst.map(async (r) => [r.status, (await r.json()).code]))
    assert.equal(outcomes.filter(([s]) => s === 200).length, 2, JSON.stringify(outcomes))
    assert.deepEqual(
      outcomes.filter(([s]) => s !== 200),
      Array(4).fill([409, 'INSUFFICIENT_BALANCE']),
    )
    assert.deepEqual(await g(await bal(pl2)), { received: 2, issued: 2, returned: 0, available: 0 })
    assert.equal(
      (await q.query(`select count(*)::int n from movement where line=$1 and kind='issue'`, [pl2]))
        .rows[0].n,
      2,
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const run0 = (sql, p) => q.query(sql, p).catch(() => {})
    await run0(
      'delete from audit_event where target in (select id from movement where line in (select id from purchase_line where purchase=any($1)))',
      [pids],
    )
    await run0(
      'delete from movement where line in (select id from purchase_line where purchase=any($1))',
      [pids],
    )
    await run0('delete from purchase_line where purchase=any($1)', [pids])
    await run0('delete from purchase where id=any($1)', [pids])
    await run0('delete from quote_line where quote=any($1)', [qts])
    await run0('delete from quotation where id=any($1)', [qts])
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from reservation where resource=any($1)', [resources])
    await run('delete from resource where id=any($1)', [resources])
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
