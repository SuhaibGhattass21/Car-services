require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'purchases: Procurement buys for jobs and the company, the manager authorizes',
  { timeout: 180000 },
  async () => {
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
    const qts = [],
      pays = []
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
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [dept, tag],
      )
      const proc = await account('staff', [
          ['post_purchases', 'organization'],
          ['get_purchases', 'organization'],
          ['get_purchases_id', 'organization'],
          ['post_purchases_id_order', 'organization'],
          ['post_purchases_id_close', 'organization'],
          ['post_purchases_id_revise', 'organization'],
        ]),
        mgr = await account('staff', [
          ['post_purchases_id_authorize', 'organization'],
          ['post_purchases_id_cancel', 'organization'],
          ['get_purchases_id_manager_view', 'organization'],
        ]),
        lim = await account('staff', [
          ['post_purchases', 'assigned'],
          ['get_purchases', 'assigned'],
          ['get_purchases_id', 'assigned'],
        ]),
        dep = await account('staff', [
          ['post_purchases', 'department'],
          ['get_purchases', 'department'],
          ['get_purchases_id', 'department'],
        ]),
        nobody = await account('staff'),
        cust = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests',
        pbase = url.replace('/requests', '/purchases')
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
            ...(o.match ? { 'if-match': `"${o.match}"` } : {}),
          },
          body: b === undefined ? undefined : JSON.stringify(b),
        })
      }
      const act = (id, name, b, u, match, o = {}) =>
        call('POST', `/${id}/${name}`, b, u, { match, ...o })
      const g = (r) => r.json()
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [deptB, tag + 'b'],
      )
      const supplier = async (o = {}) => {
        const id = randomUUID()
        providers.push(id)
        await q.query(
          `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'S',$2,false,'+201000000001','a','[]','[]',$3)`,
          [id, o.kind ?? 'supplier', o.active ?? true],
        )
        return id
      }
      const prov = await supplier()
      const J = await job({ coordinator: lim.id }),
        JB = await job({ coordinator: nobody.id }),
        JC = await job({ coordinator: lim.id, state: 'closed' })
      const wJ = await work(J, 'pending'),
        wB = await work(JB, 'pending'),
        wC = await work(JC, 'pending')
      let seq = 0
      const quote = async (jobId, w, o = {}) => {
        const id = randomUUID()
        qts.push(id)
        await q.query(
          `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state)
 values($1,$2,$3,1,'roadside',$4,now()+interval '1 day','T','EGP',1000,100,0.1,50,200,0,5000,$5,$6)`,
          [id, jobId, 'QT-' + tag + ++seq, policy, o.deposit ?? 1000, o.state ?? 'accepted'],
        )
        const mkLine = async (qty, cost) => {
          const lid = randomUUID()
          await q.query(
            `insert into quote_line(id,quote,work,kind,description,qty,unit,cost,selling,discount,fee,total) values($1,$2,$3,'part','Pads',$4,'set',$5,2500,0,0,5000)`,
            [lid, id, w, qty, cost],
          )
          return lid
        }
        return { id, mkLine }
      }
      const QA = await quote(J.id, wJ),
        QD = await quote(J.id, wJ, { deposit: 5000 }),
        QP = await quote(J.id, wJ, { state: 'draft' }),
        QB = await quote(JB.id, wB),
        QC = await quote(JC.id, wC)
      const lA1 = await QA.mkLine(4, 1000),
        lA2 = await QA.mkLine(1, 500),
        lD = await QD.mkLine(2, 1000),
        lP = await QP.mkLine(1, 100),
        lB = await QB.mkLine(1, 100),
        lC = await QC.mkLine(1, 100)
      // The deposit of QA is covered by a verified payment.
      const pay = randomUUID()
      pays.push(pay)
      await q.query(
        `insert into payment(id,request,job,method,amount,currency,payer,received,verifier,verified,state) values($1,$2,$3,'cash',1000,'EGP','x',now(),$4,now(),'verified')`,
        [pay, J.req, J.id, proc.id],
      )
      await q.query(`insert into allocation(id,payment,quote,amount) values($1,$2,$3,1000)`, [
        randomUUID(),
        pay,
        QA.id,
      ])
      const L1 = (o = {}) => ({
        description: 'Pads',
        qty: 2.5,
        unit: 'set',
        cost: 1001,
        quote_line: lA1,
        ...o,
      })
      const jobBody = (o = {}) => ({
        kind: 'job',
        job: J.id,
        provider: prov,
        location: 'Cairo',
        terms: 'Net 30',
        lines: [L1()],
        ...o,
      })
      const intBody = (o = {}) => ({
        kind: 'internal',
        department: dept,
        provider: prov,
        location: 'Cairo',
        terms: 'Net 30',
        lines: [{ description: 'Oil', qty: 10, unit: 'l', cost: 50 }],
        ...o,
      })
      const L2 = { description: 'Hose', qty: 1, unit: 'set', cost: 500, quote_line: lA2 }
      const mk = (b, u = proc, o = {}) => call('POST', '', b, u, o)
      const row = async (id) => (await q.query('select * from purchase where id=$1', [id])).rows[0]
      const created = async (b, u = proc) => {
        const r = await mk(b, u)
        assert.equal(r.status, 200, JSON.stringify(await r.clone().json()))
        return g(r)
      }

      // Create
      assert.equal((await mk(jobBody(), null)).status, 401)
      for (const bad of [
        undefined,
        [],
        {},
        { ...jobBody(), extra: 1 },
        jobBody({ kind: 'x' }),
        jobBody({ job: undefined }),
        jobBody({ department: dept }),
        intBody({ job: J.id }),
        intBody({ department: undefined }),
        jobBody({ provider: 'x' }),
        jobBody({ location: ' ' }),
        jobBody({ terms: '' }),
        jobBody({ lines: [] }),
        jobBody({ lines: [L1({ qty: 0 })] }),
        jobBody({ lines: [L1({ qty: 1.00001 })] }),
        jobBody({ lines: [L1({ cost: -1 })] }),
        jobBody({ lines: [L1({ cost: 1.5 })] }),
        jobBody({ lines: [{ ...L1(), extra: 1 }] }),
        jobBody({ lines: [L1({ quote_line: undefined })] }),
        intBody({ lines: [{ description: 'Oil', qty: 1, unit: 'l', cost: 5, quote_line: lA1 }] }),
      ])
        assert.equal((await mk(bad)).status, 400, JSON.stringify(bad))
      assert.equal((await mk(jobBody(), proc, { nokey: true })).status, 400)
      for (const u of [nobody, cust]) assert.equal((await mk(jobBody(), u)).status, 403)
      await refuse2(await mk(jobBody({ job: JB.id }), lim), 404, 'NOT_FOUND')
      await refuse2(await mk(jobBody({ job: randomUUID() })), 404, 'NOT_FOUND')
      await refuse2(
        await mk(jobBody({ job: JC.id, lines: [L1({ quote_line: lC })] })),
        409,
        'JOB_NOT_OPEN',
      )
      for (const l of [lP, lB, randomUUID()])
        await refuse2(await mk(jobBody({ lines: [L1({ quote_line: l })] })), 422, 'INVALID_LINE')
      const sNot = await supplier({ kind: 'workshop' }),
        sOff = await supplier({ active: false })
      for (const p of [sNot, sOff, randomUUID()])
        await refuse2(await mk(jobBody({ provider: p })), 422, 'INVALID_PROVIDER')
      await refuse2(await mk(intBody({ department: deptB }), dep), 422, 'INVALID_DEPARTMENT')
      await refuse2(await mk(intBody({ department: randomUUID() })), 422, 'INVALID_DEPARTMENT')
      assert.equal(
        (await q.query('select count(*)::int n from purchase where provider=any($1)', [providers]))
          .rows[0].n,
        0,
      )
      const key = randomUUID(),
        body = jobBody({
          lines: [L1(), L1({ description: 'Hose', qty: 1, cost: 500, quote_line: lA2 })],
        })
      const r1 = await mk(body, proc, { key })
      assert.equal(r1.headers.get('etag'), '"1"')
      const a = await g(r1)
      assert.deepEqual([a.version, a.state, a.related], [1, 'draft', [prov, J.id]])
      assert.deepEqual(await g(await mk(body, proc, { key })), a)
      await refuse2(await mk({ ...body, terms: 'Other' }, proc, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      const pa = await row(a.id)
      // 2.5 x 1001 = 2502.5 rounds half up to 2503, plus 500.
      assert.deepEqual(
        [
          pa.kind,
          pa.job,
          pa.department,
          pa.provider,
          pa.location,
          pa.terms,
          String(pa.total),
          pa.revision,
          pa.state,
        ],
        ['job', J.id, null, prov, 'Cairo', 'Net 30', '3003', 1, 'draft'],
      )
      assert.ok(pa.ref.startsWith('PO-'))
      assert.equal(
        (await q.query('select count(*)::int n from purchase_line where purchase=$1', [a.id])).rows[0].n,
        2,
      )
      const ia = await created(intBody()),
        ib = await created(intBody({ department: deptB }))
      assert.equal(String((await row(ia.id)).total), '500')
      assert.deepEqual([(await row(ia.id)).kind, (await row(ia.id)).job], ['internal', null])
      assert.deepEqual(ia.related, [prov, dept])

      // Reading and reach
      const list = async (qs, u = proc) => g(await call('GET', qs, undefined, u))
      const ids = async (qs, u = proc) => (await list(qs, u)).items.map((x) => x.id).sort()
      assert.equal((await call('GET', '', undefined, null)).status, 401)
      for (const u of [nobody, cust]) assert.equal((await call('GET', '', undefined, u)).status, 403)
      for (const qs of [
        '?limit=0',
        '?state=x',
        '?job=n',
        '?department=1',
        '?provider=z',
        '?x=1',
        '?cursor=zz',
      ])
        assert.equal((await call('GET', qs, undefined, proc)).status, 400, qs)
      const all = [a.id, ia.id, ib.id].sort()
      assert.deepEqual(await ids('?provider=' + prov), all)
      assert.deepEqual(await ids(`?provider=${prov}&job=${J.id}`), [a.id])
      assert.deepEqual(await ids(`?provider=${prov}&department=${dept}`), [ia.id])
      assert.deepEqual(await ids(`?provider=${prov}&state=draft`), all)
      assert.deepEqual(await ids(`?provider=${prov}&state=ordered`), [])
      assert.deepEqual(await ids('?provider=' + prov, lim), [a.id])
      assert.deepEqual(await ids('?provider=' + prov, dep), [ia.id])
      const p1 = await list(`?provider=${prov}&limit=2`)
      assert.ok(p1.next_cursor)
      const p2 = await list(`?provider=${prov}&limit=2&cursor=${p1.next_cursor}`)
      assert.deepEqual([p1.items.length, p2.items.length, p2.next_cursor], [2, 1, undefined])
      assert.equal(
        (await call('GET', `?job=${J.id}&cursor=${p1.next_cursor}`, undefined, proc)).status,
        400,
      )
      const rec = await g(await call('GET', '/' + a.id, undefined, proc))
      assert.deepEqual(
        [
          rec.id,
          rec.version,
          rec.ref,
          rec.kind,
          rec.job,
          rec.department,
          rec.provider,
          rec.location,
          rec.terms,
          rec.total,
          rec.revision,
          rec.state,
        ],
        [a.id, 1, pa.ref, 'job', J.id, null, prov, 'Cairo', 'Net 30', 3003, 1, 'draft'],
      )
      assert.equal((await call('GET', '/' + a.id, undefined, lim)).status, 200)
      for (const [id, u] of [
        [ia.id, lim],
        [ib.id, dep],
        [a.id, dep],
        [randomUUID(), proc],
      ])
        assert.equal((await call('GET', '/' + id, undefined, u)).status, 404)
      assert.equal((await call('GET', '/nope', undefined, proc)).status, 400)
      assert.equal((await call('GET', '/' + a.id, undefined, cust)).status, 403)
      const mv = await g(await call('GET', `/${a.id}/manager-view`, undefined, mgr))
      assert.deepEqual(
        [mv.id, mv.kind, mv.provider, mv.job, mv.department, mv.state, mv.total, mv.revision],
        [a.id, 'job', prov, J.id, null, 'draft', 3003, 1],
      )
      const mline = mv.lines.find((l) => l.quote_line === lA1)
      assert.deepEqual(
        [mline.qty, mline.cost, mline.approved_qty, mline.approved_cost, mline.unit],
        [2.5, 1001, 4, 1000, 'set'],
      )
      assert.equal((await call('GET', `/${a.id}/manager-view`, undefined, proc)).status, 403)
      assert.equal((await call('GET', `/${ia.id}/manager-view`, undefined, mgr)).status, 200)
      assert.equal(
        (await g(await call('GET', `/${ia.id}/manager-view`, undefined, mgr))).lines[0].approved_qty,
        null,
      )

      // Authorize: inside what the customer approved
      assert.equal((await act(a.id, 'authorize', undefined, null, 1)).status, 401)
      assert.equal((await act(a.id, 'authorize', undefined, mgr, 1, { nokey: true })).status, 400)
      assert.equal((await act(a.id, 'authorize', undefined, mgr, null)).status, 400)
      assert.equal((await act(a.id, 'authorize', { x: 1 }, mgr, 1)).status, 400)
      assert.equal((await act('nope', 'authorize', undefined, mgr, 1)).status, 400)
      for (const u of [proc, lim, nobody, cust])
        assert.equal((await act(a.id, 'authorize', undefined, u, 1)).status, 403)
      await refuse2(await act(randomUUID(), 'authorize', undefined, mgr, 1), 404, 'NOT_FOUND')
      await refuse2(await act(a.id, 'authorize', undefined, mgr, 9), 412, 'STALE_VERSION')
      // The 1001 unit cost is above the approved 1000.
      await refuse2(await act(a.id, 'authorize', undefined, mgr, 1), 409, 'COST_OVERRUN')
      const rv = await act(
        a.id,
        'revise',
        { reason: 'Match the quote', lines: [L1({ cost: 1000, qty: 3 }), L2] },
        proc,
        1,
      )
      assert.equal(rv.status, 200)
      const rvr = await g(rv)
      assert.deepEqual([rvr.version, rvr.state], [2, 'draft'])
      const pr = await row(a.id)
      assert.deepEqual([pr.revision, String(pr.total), pr.state], [2, '3500', 'draft'])
      assert.equal(
        (await q.query('select count(*)::int n from purchase_line where purchase=$1', [a.id])).rows[0].n,
        2,
      )
      await refuse2(
        await act(a.id, 'revise', { reason: 'Drop one', lines: [L1()] }, proc, 2),
        422,
        'LINES_REMOVED',
      )
      const ka = randomUUID()
      const au = await g(await act(a.id, 'authorize', undefined, mgr, 2, { key: ka }))
      assert.deepEqual([au.version, au.state], [3, 'approved'])
      assert.deepEqual(await g(await act(a.id, 'authorize', undefined, mgr, 2, { key: ka })), au)
      await refuse2(await act(a.id, 'authorize', undefined, mgr, 3), 409, 'PURCHASE_NOT_ACTIONABLE')
      // 3 are approved against 4, so 2 more would exceed the quote line.
      const over = await created(jobBody({ lines: [L1({ cost: 1000, qty: 2 })] }))
      await refuse2(await act(over.id, 'authorize', undefined, mgr, 1), 409, 'QTY_OVERRUN')
      const fit = await g(
        await act(
          over.id,
          'revise',
          { reason: 'Smaller', lines: [L1({ cost: 1000, qty: 1 })] },
          proc,
          1,
        ),
      )
      assert.equal((await act(over.id, 'authorize', undefined, mgr, fit.version)).status, 200)

      // Revise sends the purchase back to review
      for (const bad of [
        undefined,
        {},
        { reason: 'x' },
        { lines: [L1()] },
        { reason: '', lines: [L1()] },
        { reason: 'x', lines: [] },
      ])
        assert.equal((await act(a.id, 'revise', bad, proc, 3)).status, 400, JSON.stringify(bad))
      assert.equal((await act(a.id, 'revise', { reason: 'x', lines: [L1()] }, mgr, 3)).status, 403)
      await refuse2(
        await act(a.id, 'revise', { reason: 'x', lines: [L1({ quote_line: lB })] }, proc, 3),
        422,
        'INVALID_LINE',
      )
      await refuse2(
        await act(
          a.id,
          'revise',
          { reason: 'x', lines: [{ description: 'o', qty: 1, unit: 'l', cost: 1 }] },
          proc,
          3,
        ),
        422,
        'INVALID_LINE',
      )
      await refuse2(
        await act(a.id, 'revise', { reason: 'x', lines: [L1()] }, proc, 1),
        412,
        'STALE_VERSION',
      )
      const back = await g(
        await act(
          a.id,
          'revise',
          { reason: 'Cheaper', lines: [L1({ cost: 900, qty: 3 }), L2] },
          proc,
          3,
        ),
      )
      assert.deepEqual([back.version, back.state], [4, 'draft'])
      assert.equal((await row(a.id)).revision, 3)
      await refuse2(
        await act(ia.id, 'revise', { reason: 'x', lines: [L1()] }, proc, 1),
        422,
        'INVALID_LINE',
      )

      // Cancel is for uncommitted drafts
      for (const bad of [undefined, {}, { reason: '' }, { reason: 'x', extra: 1 }])
        assert.equal((await act(ib.id, 'cancel', bad, mgr, 1)).status, 400, JSON.stringify(bad))
      assert.equal((await act(ib.id, 'cancel', { reason: 'x' }, proc, 1)).status, 403)
      const cx = await g(await act(ib.id, 'cancel', { reason: 'Not needed' }, mgr, 1))
      assert.deepEqual([cx.state, cx.version], ['cancelled', 2])
      await refuse2(
        await act(ib.id, 'cancel', { reason: 'again' }, mgr, 2),
        409,
        'PURCHASE_NOT_ACTIONABLE',
      )
      await refuse2(
        await act(over.id, 'cancel', { reason: 'x' }, mgr, 3),
        409,
        'PURCHASE_NOT_ACTIONABLE',
      )

      // Order rechecks the customer's acceptance and deposit
      await refuse2(await act(a.id, 'order', undefined, proc, 4), 409, 'PURCHASE_NOT_ACTIONABLE')
      assert.equal((await act(a.id, 'authorize', undefined, mgr, 4)).status, 200)
      assert.equal((await act(a.id, 'order', undefined, mgr, 5)).status, 403)
      await refuse2(await act(a.id, 'order', undefined, proc, 1), 412, 'STALE_VERSION')
      await q.query(`update quotation set state='invalidated' where id=$1`, [QA.id])
      await refuse2(await act(a.id, 'order', undefined, proc, 5), 409, 'QUOTE_NOT_ACCEPTED')
      await q.query(`update quotation set state='accepted' where id=$1`, [QA.id])
      const ord = await g(await act(a.id, 'order', undefined, proc, 5))
      assert.deepEqual([ord.version, ord.state], [6, 'ordered'])
      await refuse2(
        await act(a.id, 'revise', { reason: 'x', lines: [L1()] }, proc, 6),
        409,
        'PURCHASE_NOT_ACTIONABLE',
      )
      const unpaid = await created(jobBody({ lines: [L1({ qty: 1, cost: 1000, quote_line: lD })] }))
      assert.equal((await act(unpaid.id, 'authorize', undefined, mgr, 1)).status, 200)
      await refuse2(await act(unpaid.id, 'order', undefined, proc, 2), 409, 'DEPOSIT_NOT_PAID')
      await q.query(`insert into allocation(id,payment,quote,amount) values($1,$2,$3,5000)`, [
        randomUUID(),
        pay,
        QD.id,
      ])
      await q.query(`update payment set state='pending' where id=$1`, [pay])
      await refuse2(await act(unpaid.id, 'order', undefined, proc, 2), 409, 'DEPOSIT_NOT_PAID')
      await q.query(`update payment set state='verified' where id=$1`, [pay])
      assert.equal((await act(unpaid.id, 'order', undefined, proc, 2)).status, 200)
      // An internal expense needs no customer gate.
      assert.equal((await act(ia.id, 'authorize', undefined, mgr, 1)).status, 200)
      assert.equal((await act(ia.id, 'order', undefined, proc, 2)).status, 200)
      // A closed job stops further buying on it.
      const late = await created(jobBody({ lines: [L1({ qty: 1, cost: 100, quote_line: lA2 })] }))
      await q.query(`update job set state='closed' where id=$1`, [J.id])
      await refuse2(await act(late.id, 'authorize', undefined, mgr, 1), 409, 'JOB_NOT_OPEN')
      await q.query(`update job set state='active' where id=$1`, [J.id])

      // Close
      assert.equal((await act(a.id, 'close', { x: 1 }, proc, 6)).status, 400)
      assert.equal((await act(a.id, 'close', undefined, mgr, 6)).status, 403)
      await refuse2(await act(late.id, 'close', undefined, proc, 1), 409, 'PURCHASE_NOT_ACTIONABLE')
      await refuse2(await act(a.id, 'close', undefined, proc, 6), 422, 'REASON_REQUIRED')
      const cl = await g(
        await act(a.id, 'close', { reason: 'Supplier could not deliver the rest' }, proc, 6),
      )
      assert.deepEqual([cl.state, cl.version], ['closed', 7])
      await q.query(`update purchase set state='received' where id=$1`, [ia.id])
      const ver = (await row(ia.id)).version
      assert.equal((await act(ia.id, 'close', undefined, proc, ver)).status, 200)
      assert.equal((await row(ia.id)).state, 'closed')
      await refuse2(await act(ia.id, 'close', undefined, proc, ver + 1), 409, 'PURCHASE_NOT_ACTIONABLE')
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where action like 'purchase_%' and target=$1`,
            [a.id],
          )
        ).rows[0].n >= 5,
        true,
      )
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const run0 = (sql, p) => q.query(sql, p).catch(() => {})
      await run0('delete from allocation where payment=any($1)', [pays])
      await run0('delete from payment where id=any($1)', [pays])
      await run0(
        'delete from purchase_line where purchase in (select id from purchase where provider=any($1))',
        [providers],
      )
      await run0(
        'delete from audit_event where target in (select id from purchase where provider=any($1))',
        [providers],
      )
      await run0('delete from purchase where provider=any($1)', [providers])
      await run0('delete from quote_line where quote=any($1)', [qts])
      await run0('delete from quotation where id=any($1)', [qts])
      const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
      await run(
        `delete from audit_event where target in (select id from dispatch where job in ${jobs})`,
        [L.vehicles],
      )
      await run('delete from reservation where resource=any($1)', [resources])
      await run('delete from resource where id=any($1)', [resources])
      await run('delete from audit_event where actor=any($1)', [made])
      await run('delete from task where id=any($1)', [L.tasks])
      await run(
        `delete from signature where handover in (select id from handover where job in ${jobs})`,
        [L.vehicles],
      )
      await run('delete from tracking where vehicle=any($1)', [L.vehicles])
      await run('delete from location_authority where vehicle=any($1)', [L.vehicles])
      await run(
        `delete from attachment where target in (select id from handover where job in ${jobs})`,
        [L.vehicles],
      )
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
      await run(
        'delete from audit_event where target in (select id from request where vehicle=any($1))',
        [L.vehicles],
      )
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
  },
)
