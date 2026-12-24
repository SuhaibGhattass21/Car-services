require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash, codeDigest } = require('../dist/modules/identity/domain/rules/credentials.rules')
const OPS_ALL = [
  'get_quotations',
  'get_quotations_id',
  'get_quotations_id_publication',
  'post_quotations_id_submit',
  'post_quotations_id_review',
  'post_quotations_id_publish',
  'post_quotations_id_discount',
  'post_quotations_id_expire',
  'post_quotations_id_invalidate',
]

test(
  'quotations: review, publish, discount, expire, invalidate, accept and decline',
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
      chs = [],
      diags = []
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
      const fin = await account(
          'staff',
          OPS_ALL.map((o) => [o, 'organization']),
        ),
        lim = await account('staff', [
          ['get_quotations', 'assigned'],
          ['get_quotations_id', 'assigned'],
          ['get_quotations_id_publication', 'assigned'],
          ['post_quotations_id_invalidate', 'assigned'],
        ]),
        crew = lim,
        nobody = await account('staff'),
        cust = await account('customer'),
        cust2 = await account('customer')
      cust.phone = (await q.query('select phone from principal where id=$1', [cust.p])).rows[0].phone
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests',
        qbase = url.replace('/requests', '/quotations')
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
        return fetch(qbase + path, {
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
      const J = await job({ coordinator: crew.id }),
        JB = await job({ coordinator: nobody.id })
      await q.query('update job set owner=$2 where id=$1', [J.id, cust.id])
      const w1 = await work(J, 'pending'),
        wB = await work(JB, 'pending')
      const future = () => new Date(Date.now() + 7 * 86400000).toISOString()
      let seq = 0
      const ins = async (jobId, w, o = {}) => {
        const id = randomUUID()
        qts.push(id)
        await q.query(
          `insert into quotation(id,job,ref,revision,previous,kind,policy,expires,issued,terms,currency,cost_basis,fixed,rate,minimum,
 company_fee,discount,total,deposit,digest,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,'Terms','EGP',1000,100,0.1,50,200,0,5000,1000,$10,$11)`,
          [
            id,
            jobId,
            o.ref ?? 'QT-' + tag + ++seq,
            o.revision ?? 1,
            o.previous ?? null,
            o.kind ?? 'roadside',
            policy,
            o.expires ?? future(),
            o.issued ?? null,
            o.digest ?? null,
            o.state ?? 'draft',
          ],
        )
        await q.query(
          `insert into quote_line(id,quote,work,kind,description,qty,unit,cost,selling,discount,fee,total,brand)
 values($1,$2,$3,'labor','Brake job',2,'hour',1000,2500,0,300,5300,'Acme')`,
          [randomUUID(), id, w],
        )
        return id
      }
      const row = async (id) => (await q.query('select * from quotation where id=$1', [id])).rows[0]
      const past = () => new Date(Date.now() - 60000).toISOString()

      // Reading
      assert.equal((await call('GET', '', undefined, null)).status, 401)
      for (const u of [cust, nobody]) assert.equal((await call('GET', '', undefined, u)).status, 403)
      for (const qs of [
        '?limit=0',
        '?state=x',
        '?job=nope',
        '?x=1',
        '?cursor=zz',
        '?updated_after=yesterday',
      ])
        assert.equal((await call('GET', qs, undefined, fin)).status, 400, qs)
      const qa = await ins(J.id, w1),
        qb = await ins(J.id, w1, { state: 'review' }),
        qx = await ins(JB.id, wB)
      const list = async (qs, u = fin) => g(await call('GET', qs, undefined, u))
      assert.deepEqual((await list('?job=' + J.id)).items.map((x) => x.id).sort(), [qa, qb].sort())
      assert.deepEqual(
        (await list(`?job=${J.id}&state=review`)).items.map((x) => x.id),
        [qb],
      )
      assert.deepEqual((await list('?job=' + JB.id, lim)).items, [])
      assert.deepEqual((await list('?job=' + J.id, lim)).items.length, 2)
      const p1 = await list(`?job=${J.id}&limit=1`)
      assert.equal(p1.items.length, 1)
      assert.ok(p1.next_cursor)
      const p2 = await list(`?job=${J.id}&limit=1&cursor=${p1.next_cursor}`)
      assert.deepEqual([p2.items.length, p2.next_cursor], [1, undefined])
      assert.notEqual(p2.items[0].id, p1.items[0].id)
      assert.equal(
        (await call('GET', `?job=${JB.id}&cursor=${p1.next_cursor}`, undefined, fin)).status,
        400,
      )
      const rec = await g(await call('GET', '/' + qa, undefined, fin))
      assert.deepEqual(
        [
          rec.id,
          rec.job,
          rec.version,
          rec.ref.startsWith('QT-'),
          rec.revision,
          rec.previous,
          rec.kind,
          rec.policy,
        ],
        [qa, J.id, 1, true, 1, null, 'roadside', policy],
      )
      assert.deepEqual(
        [
          rec.cost_basis,
          rec.fixed,
          rec.rate,
          rec.minimum,
          rec.company_fee,
          rec.discount,
          rec.total,
          rec.deposit,
          rec.currency,
          rec.state,
          rec.digest,
          rec.issued,
        ],
        [1000, 100, '0.10000000', 50, 200, 0, 5000, 1000, 'EGP', 'draft', null, null],
      )
      assert.equal((await call('GET', '/' + qa, undefined, lim)).status, 200)
      assert.equal((await call('GET', '/' + qx, undefined, lim)).status, 404)
      assert.equal((await call('GET', '/' + randomUUID(), undefined, fin)).status, 404)
      assert.equal((await call('GET', '/nope', undefined, fin)).status, 400)
      assert.equal((await call('GET', '/' + qa, undefined, cust)).status, 403)
      const pub = await g(await call('GET', `/${qa}/publication`, undefined, fin))
      assert.deepEqual(Object.keys(pub).sort(), ['expires', 'id', 'job', 'revision', 'state'])
      assert.equal((await call('GET', `/${qx}/publication`, undefined, lim)).status, 404)
      assert.equal((await call('GET', `/${qa}/publication`, undefined, nobody)).status, 403)

      // Submit and review
      const k1 = randomUUID()
      assert.equal((await act(qa, 'submit', undefined, null, 1)).status, 401)
      assert.equal((await act(qa, 'submit', undefined, fin, 1, { nokey: true })).status, 400)
      assert.equal((await act(qa, 'submit', undefined, fin, null)).status, 400)
      assert.equal((await act(qa, 'submit', { x: 1 }, fin, 1)).status, 400)
      assert.equal((await act('nope', 'submit', undefined, fin, 1)).status, 400)
      for (const u of [nobody, lim, cust])
        assert.equal((await act(qa, 'submit', undefined, u, 1)).status, 403)
      await refuse2(await act(randomUUID(), 'submit', undefined, fin, 1), 404, 'NOT_FOUND')
      await refuse2(await act(qa, 'submit', undefined, fin, 9), 412, 'STALE_VERSION')
      const s1 = await act(qa, 'submit', undefined, fin, 1, { key: k1 })
      assert.equal(s1.headers.get('etag'), '"2"')
      const sr = await g(s1)
      assert.deepEqual([sr.id, sr.version, sr.state, sr.related], [qa, 2, 'review', [J.id]])
      assert.deepEqual(await g(await act(qa, 'submit', undefined, fin, 1, { key: k1 })), sr)
      await refuse2(await act(qa, 'submit', undefined, fin, 2), 409, 'QUOTE_NOT_ACTIONABLE')
      // A repair needs a validated diagnosis for each work order it prices.
      const qr = await ins(J.id, w1, { kind: 'repair' })
      await refuse2(await act(qr, 'submit', undefined, fin, 1), 409, 'NO_VALIDATED_ESTIMATE')
      const form = randomUUID(),
        dg = randomUUID()
      L.subs.push(form)
      diags.push(dg)
      await q.query(`insert into submission(id,template,work,captured) values($1,$2,$3,now())`, [
        form,
        L.templates[0],
        w1,
      ])
      await q.query(
        `insert into diagnosis(id,work,author,form,symptoms,findings,components,proposed,labor,severity,eta,state)
 values($1,$2,$3,$4,'s','f','[]','p',1000,'low',now()+interval '1 day','validated')`,
        [dg, w1, crew.id, form],
      )
      assert.equal((await act(qr, 'submit', undefined, fin, 1)).status, 200)
      // Review: approve or return with a reason.
      for (const bad of [
        undefined,
        {},
        { decision: 'x' },
        { decision: 'return' },
        { decision: 'approve', reason: '' },
        { decision: 'approve', extra: 1 },
      ])
        assert.equal((await act(qb, 'review', bad, fin, 1)).status, 400, JSON.stringify(bad))
      const back = await g(await act(qb, 'review', { decision: 'return', reason: 'Fix labor' }, fin, 1))
      assert.deepEqual([back.state, back.version], ['draft', 2])
      await refuse2(
        await act(qb, 'review', { decision: 'approve' }, fin, 2),
        409,
        'QUOTE_NOT_ACTIONABLE',
      )
      assert.equal((await act(qb, 'submit', undefined, fin, 2)).status, 200)
      const appr = await g(await act(qb, 'review', { decision: 'approve' }, fin, 3))
      assert.deepEqual([appr.state, appr.version], ['approved', 4])
      // A quotation with a newer revision is no longer worked on.
      await ins(J.id, w1, { previous: qa, revision: 2, ref: (await row(qa)).ref })
      await refuse2(await act(qa, 'review', { decision: 'approve' }, fin, 2), 409, 'QUOTE_SUPERSEDED')

      // Publish freezes the digest
      await refuse2(await act(qr, 'publish', undefined, fin, 2), 409, 'QUOTE_NOT_ACTIONABLE')
      const late = await ins(J.id, w1, { state: 'approved', expires: past() })
      await refuse2(await act(late, 'publish', undefined, fin, 1), 409, 'QUOTE_EXPIRED')
      const pb = await g(await act(qb, 'publish', undefined, fin, 4))
      assert.deepEqual([pb.state, pb.version], ['published', 5])
      const pr = await row(qb)
      assert.match(pr.digest, /^[0-9a-f]{64}$/)
      assert.ok(pr.issued)
      // Customers see only what was issued, without cost, fee or discount.
      const view = await g(await call('GET', `/${qb}/customer-view`, undefined, cust))
      assert.deepEqual(Object.keys(view).sort(), [
        'currency',
        'deposit',
        'digest',
        'evidence',
        'expires',
        'id',
        'job',
        'kind',
        'lines',
        'ref',
        'revision',
        'state',
        'terms',
        'total',
      ])
      assert.deepEqual(
        [view.digest, view.total, view.state, view.evidence],
        [pr.digest, 5000, 'published', []],
      )
      assert.deepEqual(Object.keys(view.lines[0]).sort(), [
        'brand',
        'condition',
        'description',
        'kind',
        'qty',
        'selling',
        'total',
        'unit',
        'warranty',
      ])
      assert.equal(view.lines[0].qty, 2)
      for (const id of [qa, qr, qx])
        assert.equal((await call('GET', `/${id}/customer-view`, undefined, cust)).status, 404)
      assert.equal((await call('GET', `/${qb}/customer-view`, undefined, cust2)).status, 404)
      assert.equal((await call('GET', `/${qb}/customer-view`, undefined, fin)).status, 403)
      assert.equal((await call('GET', `/${qb}/customer-view`, undefined, null)).status, 401)

      // Discount replaces the quotation with the next revision
      for (const bad of [
        undefined,
        {},
        { amount: 0, reason: 'x' },
        { amount: 1.5, reason: 'x' },
        { amount: 10 },
        { amount: 10, reason: '' },
      ])
        assert.equal((await act(qb, 'discount', bad, fin, 5)).status, 400, JSON.stringify(bad))
      assert.equal((await act(qb, 'discount', { amount: 10, reason: 'x' }, nobody, 5)).status, 403)
      await refuse2(await act(qb, 'discount', { amount: 10, reason: 'x' }, fin, 1), 412, 'STALE_VERSION')
      await refuse2(
        await act(qb, 'discount', { amount: 5001, reason: 'x' }, fin, 5),
        422,
        'DISCOUNT_TOO_HIGH',
      )
      await refuse2(
        await act(qb, 'discount', { amount: 4500, reason: 'x' }, fin, 5),
        422,
        'DEPOSIT_TOO_HIGH',
      )
      const kd = randomUUID()
      const d1 = await g(
        await act(qb, 'discount', { amount: 500, reason: 'Goodwill' }, fin, 5, { key: kd }),
      )
      assert.deepEqual([d1.version, d1.state, d1.related], [1, 'approved', [J.id, qb]])
      assert.deepEqual(
        await g(await act(qb, 'discount', { amount: 500, reason: 'Goodwill' }, fin, 5, { key: kd })),
        d1,
      )
      const dn = await row(d1.id),
        old = await row(qb)
      assert.deepEqual(
        [
          dn.ref,
          dn.revision,
          dn.previous,
          dn.state,
          String(dn.discount),
          String(dn.total),
          String(dn.deposit),
          dn.digest,
          dn.issued,
        ],
        [old.ref, 2, qb, 'approved', '500', '4500', '1000', null, null],
      )
      assert.deepEqual([old.state, old.version], ['invalidated', 6])
      qts.push(d1.id)
      const dl = (await q.query('select count(*)::int n from quote_line where quote=$1', [d1.id]))
        .rows[0].n
      assert.equal(dl, 1)
      await refuse2(
        await act(qb, 'discount', { amount: 10, reason: 'x' }, fin, 6),
        409,
        'QUOTE_NOT_ACTIONABLE',
      )
      // The discounted revision goes out again.
      const dpub = await g(await act(d1.id, 'publish', undefined, fin, 1))
      assert.equal(dpub.state, 'published')

      // Expiry is a fact of the clock and is idempotent
      const ex = await ins(J.id, w1, {
        state: 'published',
        expires: past(),
        issued: past(),
        digest: 'a'.repeat(64),
      })
      const live = await ins(J.id, w1, { state: 'published' })
      assert.equal((await act(ex, 'expire', undefined, null)).status, 401)
      assert.equal((await act(ex, 'expire', undefined, nobody)).status, 403)
      assert.equal((await act(ex, 'expire', undefined, fin, null, { nokey: true })).status, 400)
      await refuse2(await act(live, 'expire', undefined, fin), 409, 'NOT_EXPIRED')
      const e1 = await g(await act(ex, 'expire', undefined, fin))
      assert.deepEqual([e1.state, e1.version], ['expired', 2])
      const e2 = await g(await act(ex, 'expire', undefined, fin))
      assert.deepEqual([e2.id, e2.version, e2.state], [ex, 2, 'expired'])
      await refuse2(await act(ex, 'publish', undefined, fin, 2), 409, 'QUOTE_NOT_ACTIONABLE')
      await refuse2(await act(ex, 'invalidate', { reason: 'x' }, fin, 2), 409, 'QUOTE_NOT_ACTIONABLE')

      // Invalidate
      for (const bad of [undefined, {}, { reason: '' }, { reason: 'x', extra: 1 }])
        assert.equal((await act(live, 'invalidate', bad, fin, 1)).status, 400, JSON.stringify(bad))
      assert.equal((await act(live, 'invalidate', { reason: 'x' }, nobody, 1)).status, 403)
      await refuse2(await act(qx, 'invalidate', { reason: 'x' }, lim, 1), 404, 'NOT_FOUND')
      await refuse2(await act(live, 'invalidate', { reason: 'x' }, fin, 7), 412, 'STALE_VERSION')
      const iv = await g(await act(live, 'invalidate', { reason: 'Price changed' }, lim, 1))
      assert.deepEqual([iv.state, iv.version], ['invalidated', 2])
      await refuse2(
        await act(live, 'invalidate', { reason: 'again' }, lim, 2),
        409,
        'QUOTE_NOT_ACTIONABLE',
      )

      // Accept needs the code sent for this exact quotation, revision and digest
      const digest = 'b'.repeat(64)
      const pubq = async (o = {}) => ins(J.id, w1, { state: 'published', issued: past(), digest, ...o })
      const code = '123456'
      const challenge = async (target, o = {}) => {
        const id = randomUUID()
        chs.push(id)
        await q.query(
          `insert into challenge(id,actor,phone,purpose,target,revision,digest,code_hash,expires_at,attempts)
 values($1,$2,$3,$9,$4,$5,$6,$7,now()+interval '10 minutes',$8)`,
          [
            id,
            o.actor ?? cust.p,
            cust.phone,
            target,
            o.revision ?? 1,
            o.digest ?? digest,
            codeDigest(id, o.code ?? code),
            o.attempts ?? 0,
            o.purpose ?? 'quote',
          ],
        )
        return id
      }
      const acc = (id, b, u = cust, o = {}) => call('POST', `/${id}/accept`, b, u, o)
      const body = (ch, o = {}) => ({ revision: 1, digest, challenge_id: ch, code, ...o })
      const qp = await pubq()
      let ch = await challenge(qp)
      for (const bad of [
        undefined,
        {},
        body(ch, { revision: 0 }),
        body(ch, { digest: 'zz' }),
        body(ch, { code: '12' }),
        body(ch, { challenge_id: 'x' }),
        { ...body(ch), extra: 1 },
      ])
        assert.equal((await acc(qp, bad)).status, 400, JSON.stringify(bad))
      assert.equal((await acc(qp, body(ch), null)).status, 401)
      assert.equal((await acc(qp, body(ch), fin)).status, 403)
      assert.equal((await acc(qp, body(ch), cust, { nokey: true })).status, 400)
      await refuse2(await acc(qp, body(ch), cust2), 404, 'NOT_FOUND')
      await refuse2(await acc(randomUUID(), body(ch)), 404, 'NOT_FOUND')
      await refuse2(await acc(qp, body(ch, { revision: 2 })), 412, 'STALE_REVISION')
      await refuse2(await acc(qp, body(ch, { digest: 'c'.repeat(64) })), 409, 'DIGEST_MISMATCH')
      await refuse2(await acc(qp, body(ch, { code: '000000' })), 401, 'INVALID_CODE')
      assert.equal(
        (await q.query('select attempts from challenge where id=$1', [ch])).rows[0].attempts,
        1,
      )
      // The right code with the wrong binding does not work, and a spent allowance does not either.
      const other = await challenge(qb)
      for (const wrong of [
        other,
        await challenge(qp, { actor: cust2.p }),
        await challenge(qp, { revision: 2 }),
        await challenge(qp, { digest: 'd'.repeat(64) }),
        await challenge(qp, { attempts: 5 }),
        // Accepting a tow and its fee is not approving the repair (BA-19): a code issued for dispatch is no code for a quote
        await challenge(qp, { purpose: 'dispatch' }),
        randomUUID(),
      ])
        await refuse2(await acc(qp, body(wrong)), 401, 'INVALID_CODE')
      assert.equal((await row(qp)).state, 'published')
      const ka = randomUUID()
      const ok = await acc(qp, body(ch), cust, { key: ka })
      assert.equal(ok.status, 200)
      const okr = await g(ok)
      assert.deepEqual([okr.id, okr.state, okr.version, okr.related], [qp, 'accepted', 2, [J.id]])
      assert.deepEqual(await g(await acc(qp, body(ch), cust, { key: ka })), okr)
      const ar = (await q.query('select * from quote_acceptance where quote=$1', [qp])).rows
      assert.deepEqual(
        [ar.length, ar[0].customer, ar[0].challenge, ar[0].digest],
        [1, cust.id, ch, digest],
      )
      assert.ok(
        (await q.query('select consumed_at from challenge where id=$1', [ch])).rows[0].consumed_at,
      )
      await refuse2(await acc(qp, body(ch)), 409, 'QUOTE_NOT_ACTIONABLE')
      assert.equal(
        (await g(await call('GET', `/${qp}/customer-view`, undefined, cust))).state,
        'accepted',
      )
      // An expired quotation cannot be accepted, and neither can one the customer does not own.
      const qe = await pubq({ expires: past() })
      await refuse2(await acc(qe, body(await challenge(qe))), 409, 'QUOTE_EXPIRED')
      const qj = await pubq()
      await q.query('update job set owner=$2 where id=$1', [JB.id, cust2.id])
      const qbj = await ins(JB.id, wB, { state: 'published', issued: past(), digest })
      await refuse2(await acc(qbj, body(await challenge(qbj))), 404, 'NOT_FOUND')

      // Decline
      const dec = (id, b, u = cust, o = {}) => call('POST', `/${id}/decline`, b, u, o)
      for (const bad of [
        undefined,
        {},
        { revision: 0 },
        { revision: 1, reason: '' },
        { revision: 1, extra: 1 },
      ])
        assert.equal((await dec(qj, bad)).status, 400, JSON.stringify(bad))
      assert.equal((await dec(qj, { revision: 1 }, null)).status, 401)
      assert.equal((await dec(qj, { revision: 1 }, fin)).status, 403)
      await refuse2(await dec(qj, { revision: 1 }, cust2), 404, 'NOT_FOUND')
      await refuse2(await dec(qj, { revision: 2 }), 412, 'STALE_REVISION')
      const kdc = randomUUID()
      const dr = await g(await dec(qj, { revision: 1, reason: 'Too expensive' }, cust, { key: kdc }))
      assert.deepEqual([dr.state, dr.version, dr.related], ['declined', 2, [J.id]])
      assert.deepEqual(
        await g(await dec(qj, { revision: 1, reason: 'Too expensive' }, cust, { key: kdc })),
        dr,
      )
      await refuse2(await dec(qj, { revision: 1 }), 409, 'QUOTE_NOT_ACTIONABLE')
      await refuse2(await acc(qj, body(await challenge(qj))), 409, 'QUOTE_NOT_ACTIONABLE')
      const draftOnly = await ins(J.id, w1)
      await refuse2(await dec(draftOnly, { revision: 1 }), 409, 'QUOTE_NOT_ACTIONABLE')
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where action='quote_decline' and target=$1`,
            [qj],
          )
        ).rows[0].n,
        1,
      )
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const run0 = (sql, p) => q.query(sql, p).catch(() => {})
      await run0('delete from quote_acceptance where quote=any($1)', [qts])
      await run0('delete from challenge where actor=any($1)', [made])
      await run0('delete from quote_line where quote=any($1)', [qts])
      await run0('delete from audit_event where target=any($1)', [qts])
      await run0('delete from quotation where id=any($1)', [qts])
      await run0('delete from diagnosis where id=any($1)', [diags])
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
