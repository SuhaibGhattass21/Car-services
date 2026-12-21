require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'payments settle: Finance verifies or rejects a transfer and allocates verified money to charges',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'rp' + randomBytes(4).toString('hex'),
      dept = randomUUID(),
      deptB = randomUUID(),
      depts = [],
      policy = randomUUID(),
      made = [],
      keys = [],
      roles = [],
      providers = [],
      assets = [],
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
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [dept, tag],
      )
      const all = await account('staff', [
          ['post_payments_id_verify', 'organization'],
          ['post_payments_id_allocate', 'organization'],
        ]),
        dep = await account('staff', [
          ['post_payments_id_verify', 'department'],
          ['post_payments_id_allocate', 'department'],
        ]),
        mine = await account('staff', [
          ['post_payments_id_verify', 'own'],
          ['post_payments_id_allocate', 'own'],
        ]),
        nobody = await account('staff'),
        owner = await account('customer'),
        other = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
      const get = (path, u) =>
        fetch(`${(url + '').replace('/requests', '/payments')}${path}`, {
          headers: u ? { authorization: 'Bearer ' + u.token } : {},
        })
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
          [req, 'R' + req.slice(0, 12), vehicle],
        )
        let custody = null
        if (o.custody) {
          custody = randomUUID()
          L.custody.push(custody)
          await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),$3)`, [
            custody,
            vehicle,
            o.custody,
          ])
        }
        await q.query(
          `insert into job(id,ref,request,vehicle,coordinator,custody,state) values($1,$2,$3,$4,$5,$6,$7)`,
          [
            id,
            'J' + id.slice(0, 12),
            req,
            vehicle,
            o.coordinator ?? ops.id,
            custody,
            o.state ?? 'active',
          ],
        )
        return { id, req }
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
      const ops = all
      const asset = async (o = {}) => {
        const id = randomUUID()
        assets.push(id)
        await q.query(
          `insert into asset(id,object_key,media_type,bytes,checksum,state,owner) values($1,$2,'image/jpeg',10,'c',$3,$4)`,
          [id, 'k/' + id, o.state ?? 'clean', o.owner ?? null],
        )
        return id
      }
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const call = (op, id, body, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url.replace('/requests', '/payments')}/${id}/${op}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
            ...(o.match === null ? {} : { 'if-match': `"${o.match ?? 1}"` }),
          },
          body: JSON.stringify(body),
        })
      }
      const verify = (id, body, u, o) => call('verify', id, body, u, o)
      const allocate = (id, body, u, o) => call('allocate', id, body, u, o)
      const payRole = randomUUID(),
        taskDept = randomUUID()
      const sender = nobody // took the money, holds no Finance grant
      const offerOn = async (request, state = 'accepted') => {
        const id = randomUUID()
        await q.query(
          `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,$3,'initial',50000,10000,$4,$5,$6)`,
          [id, request, 1 + Math.floor(Math.random() * 1e6), policy, ops.id, state],
        )
        return id
      }
      const component = async (offer, amount) => {
        const id = randomUUID()
        await q.query(`insert into fee_component(id,offer,description,amount) values($1,$2,'c',$3)`, [
          id,
          offer,
          amount,
        ])
        return id
      }
      const payment = async (request, o = {}) => {
        const id = randomUUID(),
          proof = (o.method ?? 'instapay') === 'instapay' ? await asset() : null
        await q.query(
          `insert into payment(id,request,job,method,amount,currency,payer,receiver,transaction_ref,proof,received,verifier,verified,state)
 values($1,$2,$3,$4,$5,'EGP','P',$6,$7,$11,now(),$8,$9,$10)`,
          [
            id,
            request,
            o.job ?? null,
            o.method ?? 'instapay',
            o.amount ?? 60000,
            o.receiver === undefined ? sender.id : o.receiver,
            o.ref === undefined ? 'T-' + id.slice(0, 8) : o.ref,
            o.state === 'verified' ? ops.id : null,
            o.state === 'verified' ? new Date() : null,
            o.state ?? 'pending',
            proof,
          ],
        )
        if ((o.state ?? 'pending') === 'pending')
          await q.query(
            `insert into task(id,department,role,request,kind,target_type,target,state) values($1,$2,$3,$4,'payment_review','payment',$5,'queued')`,
            [randomUUID(), taskDept, payRole, request, id],
          )
        return id
      }
      const payRow = async (id) =>
        (
          await q.query(`select state,version,verifier,verified,rejection from payment where id=$1`, [
            id,
          ])
        ).rows[0]
      const allocs = async (id) =>
        (
          await q.query(
            `select component,invoice_line,quote,amount::int amount,reversed_by from allocation where payment=$1 order by amount`,
            [id],
          )
        ).rows
      const taskOf = async (id) =>
        (await q.query(`select state,finished from task where target=$1`, [id])).rows[0]
      depts.push(taskDept)
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'o','O',true)`,
        [taskDept, 'k' + tag],
      )
      roles.push(payRole)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        payRole,
        'pr' + tag,
      ])

      const r1 = await req(owner.id, 'fees')
      const o1 = await offerOn(r1),
        c1 = await component(o1, 20000),
        c2 = await component(o1, 30000)

      // Access and shape of a decision.
      const a = await payment(r1)
      assert.equal((await verify(a, { decision: 'verify' }, null)).status, 401)
      for (const u of [owner, nobody])
        assert.equal((await verify(a, { decision: 'verify' }, u)).status, 403)
      assert.equal((await verify(a, { decision: 'verify' }, all, { nokey: true })).status, 400)
      assert.equal((await verify(a, { decision: 'verify' }, all, { match: null })).status, 400)
      assert.equal((await verify('nope', { decision: 'verify' }, all)).status, 400)
      for (const bad of [
        {},
        [],
        { decision: 'maybe' },
        { decision: 'reject' },
        { decision: 'reject', reason: ' ' },
        { decision: 'reject', reason: 'x', allocations: [{ component: c1, amount: 1 }] },
        { decision: 'verify', reason: '' },
        { decision: 'verify', reason: 'x'.repeat(1001) },
        { decision: 'verify', allocations: [] },
        { decision: 'verify', allocations: [{ amount: 1 }] },
        { decision: 'verify', allocations: [{ component: c1 }] },
        { decision: 'verify', allocations: [{ component: c1, amount: 0 }] },
        { decision: 'verify', allocations: [{ component: c1, amount: 1.5 }] },
        { decision: 'verify', allocations: [{ component: 'nope', amount: 1 }] },
        { decision: 'verify', allocations: [{ component: c1, quote: randomUUID(), amount: 1 }] },
        { decision: 'verify', allocations: [{ component: c1, amount: 1, extra: 1 }] },
        {
          decision: 'verify',
          allocations: [
            { component: c1, amount: 1 },
            { component: c1, amount: 2 },
          ],
        },
        { decision: 'verify', extra: 1 },
      ])
        assert.equal((await verify(a, bad, all)).status, 400, JSON.stringify(bad).slice(0, 90))
      await refuse(await verify(randomUUID(), { decision: 'verify' }, all), 404, 'NOT_FOUND')
      await refuse(await verify(a, { decision: 'verify' }, dep), 404, 'NOT_FOUND')
      await refuse(await verify(a, { decision: 'verify' }, all, { match: 4 }), 412, 'STALE_VERSION')
      await refuse(
        await verify(
          await payment(r1, { state: 'verified', method: 'cash', ref: null }),
          { decision: 'verify' },
          all,
        ),
        409,
        'INVALID_STATE',
      )
      await refuse(
        await verify(
          await payment(r1, { state: 'rejected', method: 'cash', ref: null }),
          { decision: 'verify' },
          all,
        ),
        409,
        'INVALID_STATE',
      )
      // Whoever took the money cannot approve it.
      await refuse(
        await verify(await payment(r1, { receiver: all.id }), { decision: 'verify' }, all),
        403,
        'SELF_VERIFICATION',
      )
      assert.equal((await payRow(a)).state, 'pending', 'a refusal changes nothing')

      // Reject: needs a reason, closes the review and keeps who decided.
      const rej = await payment(r1)
      const key = randomUUID()
      const rr = await verify(
        rej,
        { decision: 'reject', reason: ' Amount does not match the transfer ' },
        all,
        { key },
      )
      assert.equal(rr.status, 200, JSON.stringify(await rr.clone().json()))
      const rejected = await rr.json()
      assert.deepEqual(
        [rejected.id, rejected.version, rejected.state, rejected.related],
        [rej, 2, 'rejected', []],
      )
      assert.equal(rr.headers.get('etag'), '"2"')
      const rx = await payRow(rej)
      assert.deepEqual(
        [rx.state, rx.rejection, rx.verifier, rx.verified],
        ['rejected', 'Amount does not match the transfer', all.id, null],
      )
      const rt = await taskOf(rej)
      assert.deepEqual([rt.state, rt.finished !== null], ['returned', true])
      const ra = (
        await q.query(
          `select actor,reason from audit_event where target=$1 and action='payment_reject'`,
          [rej],
        )
      ).rows
      assert.deepEqual(ra, [{ actor: all.p, reason: 'Amount does not match the transfer' }])
      assert.deepEqual(
        await (
          await verify(
            rej,
            { decision: 'reject', reason: ' Amount does not match the transfer ' },
            all,
            { key, match: 1 },
          )
        ).json(),
        rejected,
        'replay',
      )
      await refuse(
        await verify(rej, { decision: 'reject', reason: 'x' }, all, { key }),
        409,
        'IDEMPOTENCY_CONFLICT',
      )
      await refuse(await verify(rej, { decision: 'verify' }, all, { match: 2 }), 409, 'INVALID_STATE')

      // Verify: records the verifier, closes the review, and frees nothing else.
      const ok = await verify(a, { decision: 'verify', reason: 'Matches the bank app' }, all)
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const verified = await ok.json()
      assert.deepEqual([verified.version, verified.state, verified.related], [2, 'verified', []])
      const vx = await payRow(a)
      assert.deepEqual(
        [vx.state, vx.verifier, vx.verified !== null, vx.rejection],
        ['verified', all.id, true, null],
      )
      assert.deepEqual([(await taskOf(a)).state], ['approved'])
      assert.deepEqual(
        (
          await q.query(
            `select actor,reason from audit_event where target=$1 and action='payment_verify'`,
            [a],
          )
        ).rows,
        [{ actor: all.p, reason: 'Matches the bank app' }],
      )

      // One transfer is credited once, whatever screenshot came with it.
      const ref = 'DUP-' + tag
      const first = await payment(r1, { ref }),
        again = await payment(r1, { ref })
      assert.equal((await verify(first, { decision: 'verify' }, all)).status, 200)
      await refuse(await verify(again, { decision: 'verify' }, all), 409, 'DUPLICATE_TRANSACTION')
      assert.equal((await payRow(again)).state, 'pending')
      assert.equal(
        (await verify(again, { decision: 'reject', reason: 'Same transfer as the first' }, all)).status,
        200,
      )
      // Cash has no reference, so two cash payments are not duplicates.
      const cashA = await payment(r1, { method: 'cash', ref: null }),
        cashB = await payment(r1, { method: 'cash', ref: null })
      for (const id of [cashA, cashB])
        assert.equal((await verify(id, { decision: 'verify' }, all)).status, 200)

      // Verify with allocations applies the money in the same step, or not at all.
      const r2 = await req(owner.id, 'fees')
      const o2 = await offerOn(r2),
        d1 = await component(o2, 20000),
        d2 = await component(o2, 30000),
        d3 = await component(o2, 40000)
      const draftOffer = await offerOn(r2, 'published'),
        notAccepted = await component(draftOffer, 1000)
      const otherReq = await req(owner.id, 'fees'),
        foreign = await component(await offerOn(otherReq), 1000)
      const p2 = await payment(r2, { amount: 60000 })
      for (const [label, allocations] of [
        [
          'more than the payment',
          [
            { component: d3, amount: 40000 },
            { component: d2, amount: 30000 },
          ],
        ],
        ['more than the charge', [{ component: d1, amount: 20001 }]],
        ['a charge of another request', [{ component: foreign, amount: 10 }]],
        ['a charge of an offer that is not accepted', [{ component: notAccepted, amount: 10 }]],
        ['a charge that does not exist', [{ component: randomUUID(), amount: 10 }]],
        ['an invoice line that does not exist', [{ invoice_line: randomUUID(), amount: 10 }]],
        ['a quote that does not exist', [{ quote: randomUUID(), amount: 10 }]],
      ]) {
        const r = await verify(p2, { decision: 'verify', allocations }, all)
        assert.ok([422].includes(r.status), `${label}: ${r.status}`)
        assert.equal((await payRow(p2)).state, 'pending', label + ' leaves the payment pending')
        assert.deepEqual(await allocs(p2), [], label + ' allocates nothing')
      }
      const good = await verify(
        p2,
        {
          decision: 'verify',
          allocations: [
            { component: d1, amount: 20000 },
            { component: d2, amount: 10000 },
          ],
        },
        all,
      )
      assert.equal(good.status, 200, JSON.stringify(await good.clone().json()))
      const goodReceipt = await good.json()
      assert.equal(goodReceipt.related.length, 2)
      assert.deepEqual(await allocs(p2), [
        { component: d2, invoice_line: null, quote: null, amount: 10000, reversed_by: null },
        { component: d1, invoice_line: null, quote: null, amount: 20000, reversed_by: null },
      ])

      // Allocate: only verified money, only to charges of this request, never more than a charge or the payment holds.
      const pend = await payment(r2)
      await refuse(
        await allocate(pend, { allocations: [{ component: d2, amount: 100 }] }, all),
        409,
        'NOT_VERIFIED',
      )
      assert.equal(
        (await allocate(p2, { allocations: [{ component: d2, amount: 100 }] }, nobody)).status,
        403,
      )
      assert.equal(
        (await allocate(p2, { allocations: [{ component: d2, amount: 100 }] }, null)).status,
        401,
      )
      assert.equal(
        (await allocate(p2, { allocations: [{ component: d2, amount: 100 }] }, all, { nokey: true }))
          .status,
        400,
      )
      assert.equal(
        (await allocate(p2, { allocations: [{ component: d2, amount: 100 }] }, all, { match: null }))
          .status,
        400,
      )
      assert.equal((await allocate(p2, {}, all, { match: 2 })).status, 400)
      assert.equal(
        (await allocate(p2, { allocations: [{ component: d2, amount: 100 }], x: 1 }, all, { match: 2 }))
          .status,
        400,
      )
      await refuse(
        await allocate(randomUUID(), { allocations: [{ component: d2, amount: 100 }] }, all),
        404,
        'NOT_FOUND',
      )
      await refuse(
        await allocate(p2, { allocations: [{ component: d2, amount: 100 }] }, all, { match: 1 }),
        412,
        'STALE_VERSION',
      )
      // d1 is fully paid and d2 has 20000 left.
      await refuse(
        await allocate(p2, { allocations: [{ component: d1, amount: 1 }] }, all, { match: 2 }),
        422,
        'OVER_ALLOCATED',
      )
      await refuse(
        await allocate(p2, { allocations: [{ component: d2, amount: 20001 }] }, all, { match: 2 }),
        422,
        'OVER_ALLOCATED',
      )
      await refuse(
        await allocate(p2, { allocations: [{ component: foreign, amount: 1 }] }, all, { match: 2 }),
        422,
        'INVALID_TARGET',
      )
      const akey = randomUUID()
      const al = await allocate(p2, { allocations: [{ component: d2, amount: 20000 }] }, all, {
        match: 2,
        key: akey,
      })
      assert.equal(al.status, 200, JSON.stringify(await al.clone().json()))
      const alr = await al.json()
      assert.deepEqual([alr.version, alr.state, alr.related.length], [3, 'verified', 1])
      assert.equal(al.headers.get('etag'), '"3"')
      assert.equal(
        (await allocs(p2)).reduce((n, x) => n + x.amount, 0),
        50000,
      )
      assert.deepEqual(
        await (
          await allocate(p2, { allocations: [{ component: d2, amount: 20000 }] }, all, {
            match: 2,
            key: akey,
          })
        ).json(),
        alr,
        'replay',
      )
      await refuse(
        await allocate(p2, { allocations: [{ component: d2, amount: 1 }] }, all, {
          match: 2,
          key: akey,
        }),
        409,
        'IDEMPOTENCY_CONFLICT',
      )
      assert.equal((await allocs(p2)).length, 3)
      // 10000 of the payment is left, and every charge is paid.
      await refuse(
        await allocate(p2, { allocations: [{ component: d2, amount: 1 }] }, all, { match: 3 }),
        422,
        'OVER_ALLOCATED',
      )
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where target=$1 and action='payment_allocate'`,
            [p2],
          )
        ).rows[0].n,
        1,
      )

      // Invoice lines and quote deposits are targets too, for the same job only.
      const jb = await job(),
        other2 = await job()
      const jOffer = await offerOn(jb.req),
        jc = await component(jOffer, 9000)
      const inv = randomUUID(),
        line = randomUUID(),
        draftInv = randomUUID(),
        draftLine = randomUUID(),
        otherInv = randomUUID(),
        otherLine = randomUUID()
      const invoice = async (id, lid, job, state, comp) => {
        await q.query(
          `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state) values($1,$2,1,$3,'EGP',0,0,9000,$4)`,
          [id, 'I' + id.slice(0, 10), job, state],
        )
        await q.query(
          `insert into invoice_line(id,invoice,component,description,qty,price,discount,total) values($1,$2,$3,'l',1,9000,0,9000)`,
          [lid, id, comp],
        )
      }
      await invoice(inv, line, jb.id, 'issued', jc)
      await invoice(draftInv, draftLine, jb.id, 'draft', jc)
      await invoice(otherInv, otherLine, other2.id, 'issued', jc)
      const quote = randomUUID(),
        openQuote = randomUUID()
      for (const [id, state, jobId] of [
        [quote, 'accepted', jb.id],
        [openQuote, 'published', jb.id],
      ])
        await q.query(
          `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,digest,state)
 values($1,$2,$3,1,'repair',$4,now()+interval '1 day','t','EGP',0,0,0,0,0,0,5000,2000,'d',$5)`,
          [id, jobId, 'Q' + id.slice(0, 10), policy, state],
        )
      const p3 = await payment(jb.req, { state: 'verified', job: jb.id, amount: 8000 })
      await refuse(
        await allocate(p3, { allocations: [{ invoice_line: draftLine, amount: 1 }] }, all, { match: 1 }),
        422,
        'INVALID_TARGET',
      )
      await refuse(
        await allocate(p3, { allocations: [{ invoice_line: otherLine, amount: 1 }] }, all, { match: 1 }),
        422,
        'INVALID_TARGET',
      )
      await refuse(
        await allocate(p3, { allocations: [{ quote: openQuote, amount: 1 }] }, all, { match: 1 }),
        422,
        'INVALID_TARGET',
      )
      await refuse(
        await allocate(p3, { allocations: [{ quote: quote, amount: 2001 }] }, all, { match: 1 }),
        422,
        'OVER_ALLOCATED',
      )
      const both = await allocate(
        p3,
        {
          allocations: [
            { invoice_line: line, amount: 6000 },
            { quote, amount: 2000 },
          ],
        },
        all,
        { match: 1 },
      )
      assert.equal(both.status, 200, JSON.stringify(await both.clone().json()))
      assert.deepEqual(await allocs(p3), [
        { component: null, invoice_line: null, quote, amount: 2000, reversed_by: null },
        { component: null, invoice_line: line, quote: null, amount: 6000, reversed_by: null },
      ])
      // The invoice line has 3000 left, but this payment is spent.
      await refuse(
        await allocate(p3, { allocations: [{ invoice_line: line, amount: 1 }] }, all, { match: 2 }),
        422,
        'OVER_ALLOCATED',
      )
      const p4 = await payment(jb.req, { state: 'verified', job: jb.id, amount: 8000 })
      await refuse(
        await allocate(p4, { allocations: [{ invoice_line: line, amount: 3001 }] }, all, { match: 1 }),
        422,
        'OVER_ALLOCATED',
      )
      assert.equal(
        (await allocate(p4, { allocations: [{ invoice_line: line, amount: 3000 }] }, all, { match: 1 }))
          .status,
        200,
      )

      // Reach: a department only reaches payments on requests it holds a task on.
      const r3 = await req(owner.id, 'fees', { creator: mine.p })
      const p6 = await payment(r3, { state: 'verified', amount: 100 })
      await refuse(
        await allocate(p6, { allocations: [{ component: d1, amount: 1 }] }, dep, { match: 1 }),
        404,
        'NOT_FOUND',
      )
      await refuse(
        await allocate(p6, { allocations: [{ component: d1, amount: 1 }] }, mine, { match: 1 }),
        422,
        'INVALID_TARGET',
      )
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const rq = `(select id from request where vehicle=any($1))`
      const pay = `(select id from payment where request in ${rq})`
      await run(`delete from audit_event where target in ${pay}`, [L.vehicles])
      await run('delete from audit_event where actor=any($1)', [made])
      await run(`delete from allocation where payment in ${pay}`, [L.vehicles])
      await run(
        `delete from invoice_line where invoice in (select id from invoice where job in (select id from job where request in ${rq}))`,
        [L.vehicles],
      )
      await run(`delete from invoice where job in (select id from job where request in ${rq})`, [
        L.vehicles,
      ])
      await run(`delete from quotation where job in (select id from job where request in ${rq})`, [
        L.vehicles,
      ])
      await run(`delete from task where request in ${rq}`, [L.vehicles])
      await run(`delete from payment where request in ${rq}`, [L.vehicles])
      await run(
        `delete from fee_component where offer in (select id from fee_offer where request in ${rq})`,
        [L.vehicles],
      )
      await run(`delete from fee_offer where request in ${rq}`, [L.vehicles])
      await run('delete from asset where id=any($1)', [assets])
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
      await run('delete from department where id=any($1)', [depts])
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
    }
  },
)
