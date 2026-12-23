require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'adjustments: refunds, credits and debits need two independent approvals',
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
    const pays = []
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
      const fin = await account('staff', [
          ['get_adjustments', 'organization'],
          ['get_adjustments_id', 'organization'],
          ['post_adjustments', 'organization'],
          ['post_adjustments_id_apply', 'organization'],
        ]),
        fin2 = await account('staff', [
          ['get_adjustments', 'organization'],
          ['get_adjustments_id', 'organization'],
          ['post_adjustments', 'organization'],
          ['post_adjustments_id_apply', 'organization'],
        ]),
        lim = await account('staff', [
          ['get_adjustments', 'assigned'],
          ['get_adjustments_id', 'assigned'],
          ['post_adjustments', 'assigned'],
          ['post_adjustments_id_apply', 'assigned'],
        ]),
        mgr = await account('staff'),
        sa = await account('staff'),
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
      const base = url.replace('/requests', '/adjustments')
      const call = (method, path, b, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(base + path, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(method === 'POST' && !o.nokey ? { 'idempotency-key': key } : {}),
            ...(o.match !== undefined ? { 'if-match': `"${o.match}"` } : {}),
          },
          body: b === undefined ? undefined : JSON.stringify(b),
        })
      }
      const refuse2 = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const g = (r) => r.json()
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'c','C',true)`,
        [deptB, tag + 'b'],
      )
      const J = await job({ coordinator: lim.id }),
        JB = await job({ coordinator: nobody.id }),
        J2 = await job({ coordinator: lim.id })
      const payOf = async (j, method, state, o = {}) => {
        const id = randomUUID()
        pays.push(id)
        let proof = null
        if (method === 'instapay') {
          proof = randomUUID()
          assets.push(proof)
          await q.query(
            `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/jpeg',10,'x','clean')`,
            [proof, fin.p, 'ek/' + proof],
          )
        }
        await q.query(
          `insert into payment(id,request,job,method,amount,currency,payer,transaction_ref,proof,received,state,verifier,verified)
 values($1,$2,$3,$4,$5,'EGP',$6,$7,$8,now(),$9,$10,$11)`,
          [
            id,
            j.req,
            j.id,
            method,
            o.amount ?? 10000,
            o.payer ?? 'acct-' + id.slice(0, 6),
            proof ? 'tx' + id.slice(0, 8) : null,
            proof,
            state,
            state === 'verified' ? fin.id : null,
            state === 'verified' ? new Date() : null,
          ],
        )
        return id
      }
      const invOf = async (j, state, total = 20000) => {
        const id = randomUUID()
        await q.query(
          `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state) values($1,$2,1,$3,'EGP',0,0,$4,$5)`,
          [id, 'I' + id.slice(0, 12), j.id, total, state],
        )
        return id
      }
      const payI = await payOf(J, 'instapay', 'verified', { payer: 'acct-main' }),
        payC = await payOf(J, 'cash', 'verified', { amount: 5000 }),
        payP = await payOf(J, 'instapay', 'pending'),
        payB = await payOf(JB, 'instapay', 'verified'),
        invI = await invOf(J, 'issued'),
        invD = await invOf(J, 'draft'),
        invS = await invOf(J2, 'settled', 3000),
        invB = await invOf(JB, 'issued')
      const refund = (o = {}) => ({
        kind: 'refund',
        payment: payI,
        amount: 1000,
        reason: 'Overpaid',
        destination: 'acct-main',
        ...o,
      })
      const mk = (b, u = fin, o = {}) => call('POST', '', b, u, o)
      const rowOf = async (id) => (await q.query('select * from adjustment where id=$1', [id])).rows[0]
      const assetOf = async (o = {}) => {
        const id = randomUUID()
        assets.push(id)
        await q.query(
          `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/jpeg',10,'x',$4)`,
          [id, o.owner ?? fin2.p, 'ek/' + id, o.state ?? 'clean'],
        )
        return id
      }
      const vote = async (adj, who, capacity, decision = 'approve', o = {}) => {
        const a = await rowOf(adj)
        await q.query(
          `insert into approval(id,target_type,target,revision,action,department,voter,capacity,decision,voted_at)
 values($1,'adjustment',$2,$3,$4,$5,$6,$7,$8,now())`,
          [
            randomUUID(),
            adj,
            o.revision ?? a.version,
            o.action ?? (a.kind === 'refund' ? 'refund' : 'financial_adjustment'),
            o.department ?? dept,
            who.id,
            capacity,
            decision,
          ],
        )
      }

      // ---- Creating
      assert.equal((await mk(refund(), null)).status, 401)
      for (const bad of [
        undefined,
        [],
        {},
        { ...refund(), extra: 1 },
        refund({ kind: 'gift' }),
        refund({ payment: undefined }),
        refund({ payment: 'x' }),
        refund({ amount: 0 }),
        refund({ amount: 1.5 }),
        refund({ amount: '5' }),
        refund({ reason: '' }),
        refund({ destination: '' }),
        { kind: 'credit', amount: 5, reason: 'r' },
        { kind: 'debit', payment: payI, amount: 5, reason: 'r' },
      ])
        assert.equal((await mk(bad)).status, 400, JSON.stringify(bad))
      assert.equal((await mk(refund(), fin, { nokey: true })).status, 400)
      for (const u of [nobody, cust]) assert.equal((await mk(refund(), u)).status, 403)
      await refuse2(await mk(refund({ payment: payB }), lim), 404, 'NOT_FOUND')
      await refuse2(
        await mk({ kind: 'credit', invoice: invB, amount: 5, reason: 'r' }, lim),
        404,
        'NOT_FOUND',
      )
      await refuse2(await mk(refund({ payment: randomUUID() })), 404, 'NOT_FOUND')
      await refuse2(await mk(refund({ payment: payP })), 409, 'PAYMENT_NOT_VERIFIED')
      await refuse2(await mk(refund({ destination: undefined })), 422, 'DESTINATION_REQUIRED')
      await refuse2(await mk(refund({ destination: 'someone-else' })), 422, 'WRONG_ACCOUNT')
      await refuse2(await mk(refund({ amount: 10001 })), 422, 'AMOUNT_EXCEEDS')
      await refuse2(await mk(refund({ invoice: invB })), 422, 'MISMATCH')
      await refuse2(
        await mk({ kind: 'credit', invoice: invD, amount: 5, reason: 'r' }),
        409,
        'INVOICE_NOT_ADJUSTABLE',
      )
      await refuse2(
        await mk({ kind: 'debit', invoice: invD, amount: 5, reason: 'r' }),
        409,
        'INVOICE_NOT_ADJUSTABLE',
      )
      await refuse2(
        await mk({ kind: 'credit', invoice: invI, amount: 20001, reason: 'r' }),
        422,
        'AMOUNT_EXCEEDS',
      )
      assert.equal(
        (
          await q.query(
            'select count(*)::int n from adjustment where payment=any($1) or invoice=any($2)',
            [pays, [invI, invD, invS, invB]],
          )
        ).rows[0].n,
        0,
      )
      const key = randomUUID()
      const r1 = await mk(refund({ invoice: invI }), fin, { key })
      assert.equal(r1.headers.get('etag'), '"1"')
      const A = await g(r1)
      assert.deepEqual([A.version, A.state, A.related], [1, 'requested', [payI, invI]])
      assert.deepEqual(await g(await mk(refund({ invoice: invI }), fin, { key })), A)
      await refuse2(await mk(refund({ amount: 5 }), fin, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      const ra = await rowOf(A.id)
      assert.deepEqual(
        [
          ra.kind,
          ra.payment,
          ra.invoice,
          Number(ra.amount),
          ra.reason,
          ra.destination,
          ra.evidence,
          ra.state,
        ],
        ['refund', payI, invI, 1000, 'Overpaid', 'acct-main', null, 'requested'],
      )
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where action='adjustment_create' and target=$1`,
            [A.id],
          )
        ).rows[0].n,
        1,
      )
      // Cash goes to a documented method; held amounts count against the cap.
      const C = await g(
        await mk(refund({ payment: payC, amount: 5000, destination: 'Cash at the desk' })),
      )
      await refuse2(
        await mk(refund({ payment: payC, amount: 1, destination: 'x' })),
        422,
        'AMOUNT_EXCEEDS',
      )
      const CR = await g(await mk({ kind: 'credit', invoice: invS, amount: 3000, reason: 'Goodwill' }))
      await refuse2(
        await mk({ kind: 'credit', invoice: invS, amount: 1, reason: 'again' }),
        422,
        'AMOUNT_EXCEEDS',
      )
      const D = await g(await mk({ kind: 'debit', invoice: invI, amount: 99999, reason: 'Extra part' }))
      assert.equal(D.state, 'requested')

      // ---- Reading
      const ids = async (qs, u = fin) =>
        (await g(await call('GET', qs, undefined, u))).items.map((x) => x.id).sort()
      const mine = [A.id, C.id, CR.id, D.id]
      const own = async (qs, u = fin) => (await ids(qs, u)).filter((x) => mine.includes(x))
      assert.equal((await call('GET', '', undefined, null)).status, 401)
      for (const u of [nobody, cust]) assert.equal((await call('GET', '', undefined, u)).status, 403)
      for (const qs of [
        '?limit=0',
        '?invoice=x',
        '?payment=1',
        '?evidence=z',
        '?state=gone',
        '?x=1',
        '?cursor=zz',
      ])
        assert.equal((await call('GET', qs, undefined, fin)).status, 400, qs)
      assert.deepEqual(await own(''), [...mine].sort())
      assert.deepEqual(await ids('?payment=' + payI), [A.id])
      assert.deepEqual(await ids('?payment=' + payC), [C.id])
      assert.deepEqual(await ids('?invoice=' + invI), [A.id, D.id].sort())
      assert.deepEqual(await ids(`?invoice=${invI}&payment=${payI}&state=requested`), [A.id])
      assert.deepEqual(await ids('?invoice=' + invS), [CR.id])
      assert.deepEqual(await ids('?evidence=' + randomUUID()), [])
      assert.deepEqual(await ids('?invoice=' + invB), [])
      assert.deepEqual(await own('', lim), [...mine].sort())
      const p1 = await g(await call('GET', `?invoice=${invI}&limit=1`, undefined, fin))
      assert.equal(p1.items.length, 1)
      assert.ok(p1.next_cursor)
      const p2 = await g(
        await call('GET', `?invoice=${invI}&limit=1&cursor=${p1.next_cursor}`, undefined, fin),
      )
      assert.deepEqual([p2.items.length, p2.next_cursor], [1, undefined])
      assert.equal(
        (await call('GET', `?invoice=${invS}&cursor=${p1.next_cursor}`, undefined, fin)).status,
        400,
      )
      const one = await call('GET', '/' + A.id, undefined, lim)
      assert.equal(one.headers.get('etag'), '"1"')
      const ao = await g(one)
      assert.deepEqual(
        [
          ao.id,
          ao.version,
          ao.kind,
          ao.payment,
          ao.invoice,
          ao.amount,
          ao.reason,
          ao.destination,
          ao.evidence,
          ao.state,
        ],
        [A.id, 1, 'refund', payI, invI, 1000, 'Overpaid', 'acct-main', undefined, 'requested'],
      )
      assert.ok(ao.created_at && ao.updated_at)
      assert.equal((await call('GET', '/' + randomUUID(), undefined, fin)).status, 404)
      assert.equal((await call('GET', '/nope', undefined, fin)).status, 400)
      for (const u of [nobody, cust])
        assert.equal((await call('GET', '/' + A.id, undefined, u)).status, 403)
      // Reach: an adjustment on a job the reader has no part in stays hidden.
      const hid = randomUUID()
      await q.query(
        `insert into adjustment(id,payment,kind,amount,reason,destination,state) values($1,$2,'refund',1,'x','y','requested')`,
        [hid, payB],
      )
      assert.equal((await call('GET', '/' + hid, undefined, lim)).status, 404)
      assert.equal((await call('GET', '/' + hid, undefined, fin)).status, 200)
      await q.query('delete from adjustment where id=$1', [hid])

      // ---- Applying
      const apply = (id, b, match, u = fin2, o = {}) =>
        call('POST', `/${id}/apply`, b, u, { match, ...o })
      for (const bad of [[], { proof: 'x' }, { proof: 5 }, { other: 1 }])
        assert.equal((await apply(A.id, bad, 1)).status, 400, JSON.stringify(bad))
      assert.equal((await apply(A.id, {}, undefined)).status, 400)
      assert.equal((await apply(A.id, {}, 1, fin2, { nokey: true })).status, 400)
      assert.equal((await apply('nope', {}, 1)).status, 400)
      assert.equal((await apply(A.id, {}, 1, null)).status, 401)
      for (const u of [nobody, cust]) assert.equal((await apply(A.id, {}, 1, u)).status, 403)
      await refuse2(await apply(randomUUID(), {}, 1), 404, 'NOT_FOUND')
      await refuse2(await apply(A.id, {}, 9), 412, 'STALE_VERSION')
      await refuse2(await apply(A.id, {}, 1, fin), 403, 'SELF_APPLY')
      // Without both approvals nothing happens.
      await refuse2(await apply(A.id, {}, 1), 409, 'APPROVALS_MISSING')
      await vote(A.id, mgr, 'manager')
      await refuse2(await apply(A.id, {}, 1), 409, 'APPROVALS_MISSING')
      // The requester's own vote, a manager of another department, a stale revision and the wrong action do not count.
      await vote(A.id, fin, 'super')
      await refuse2(await apply(A.id, {}, 1), 409, 'APPROVALS_MISSING')
      await vote(A.id, sa, 'super', 'approve', { revision: 7 })
      await refuse2(await apply(A.id, {}, 1), 409, 'APPROVALS_MISSING')
      const wrong = await g(await mk({ kind: 'credit', invoice: invI, amount: 10, reason: 'r' }))
      await vote(wrong.id, mgr, 'manager', 'approve', { department: deptB })
      await vote(wrong.id, sa, 'super')
      await refuse2(await apply(wrong.id, {}, 1), 409, 'APPROVALS_MISSING')
      const act = await g(await mk({ kind: 'credit', invoice: invI, amount: 10, reason: 'r' }))
      await vote(act.id, mgr, 'manager', 'approve', { action: 'refund' })
      await vote(act.id, sa, 'super', 'approve', { action: 'refund' })
      await refuse2(await apply(act.id, {}, 1), 409, 'APPROVALS_MISSING')
      for (const id of [A.id, wrong.id, act.id]) assert.equal((await rowOf(id)).state, 'requested')
      // Both approve: a refund then needs proof of the money going back.
      await vote(A.id, sa, 'super')
      await refuse2(await apply(A.id, {}, 1), 422, 'PROOF_REQUIRED')
      for (const bad of [
        await assetOf({ state: 'pending' }),
        await assetOf({ owner: nobody.p }),
        randomUUID(),
      ])
        await refuse2(await apply(A.id, { proof: bad }, 1), 422, 'INVALID_PROOF')
      // The balance is checked again under lock.
      await q.query(
        `insert into adjustment(id,payment,kind,amount,reason,destination,state) values($1,$2,'refund',9500,'x','y','applied')`,
        [randomUUID(), payI],
      )
      const proof = await assetOf()
      await refuse2(await apply(A.id, { proof }, 1), 422, 'AMOUNT_EXCEEDS')
      await q.query(`delete from adjustment where payment=$1 and amount=9500`, [payI])
      await q.query(`update payment set state='pending',verifier=null,verified=null where id=$1`, [payI])
      await refuse2(await apply(A.id, { proof }, 1), 409, 'PAYMENT_NOT_VERIFIED')
      await q.query(`update payment set state='verified',verifier=$2,verified=now() where id=$1`, [
        payI,
        fin.id,
      ])
      assert.equal((await rowOf(A.id)).state, 'requested')
      const ak = randomUUID()
      const ap = await apply(A.id, { proof }, 1, fin2, { key: ak })
      assert.equal(ap.headers.get('etag'), '"2"')
      const applied = await g(ap)
      assert.deepEqual([applied.version, applied.state, applied.related], [2, 'applied', [payI, invI]])
      assert.deepEqual(await g(await apply(A.id, { proof }, 1, fin2, { key: ak })), applied)
      const rap = await rowOf(A.id)
      assert.deepEqual([rap.state, rap.version, rap.evidence], ['applied', 2, proof])
      assert.equal(
        (
          await q.query(`select count(*)::int n from attachment where target=$1 and asset=$2`, [
            A.id,
            proof,
          ])
        ).rows[0].n,
        1,
      )
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where action='adjustment_apply' and target=$1`,
            [A.id],
          )
        ).rows[0].n,
        1,
      )
      assert.deepEqual(await ids('?evidence=' + proof), [A.id])
      assert.deepEqual(await ids('?state=applied&payment=' + payI), [A.id])
      await refuse2(await apply(A.id, { proof }, 2), 409, 'NOT_APPLICABLE')
      // A credit needs no proof; a rejection ends it for good.
      await vote(CR.id, mgr, 'acting')
      await vote(CR.id, sa, 'super')
      assert.equal((await g(await apply(CR.id, {}, 1))).state, 'applied')
      assert.equal((await rowOf(CR.id)).evidence, null)
      await vote(D.id, mgr, 'manager', 'reject')
      await vote(D.id, sa, 'super')
      const rej = await g(await apply(D.id, {}, 1))
      assert.deepEqual([rej.version, rej.state], [2, 'rejected'])
      assert.equal((await rowOf(D.id)).state, 'rejected')
      await refuse2(await apply(D.id, {}, 2), 409, 'NOT_APPLICABLE')
      // A credit over what is still left, or on an invoice that changed, is refused at the last step.
      const G = await g(await mk({ kind: 'credit', invoice: invI, amount: 500, reason: 'again' }))
      await vote(G.id, mgr, 'manager')
      await vote(G.id, sa, 'super')
      await q.query(`update invoice set state='draft' where id=$1`, [invI])
      await refuse2(await apply(G.id, {}, 1), 409, 'INVOICE_NOT_ADJUSTABLE')
      await q.query(`update invoice set state='issued' where id=$1`, [invI])
      await q.query(
        `insert into adjustment(id,invoice,kind,amount,reason,state) values($1,$2,'credit',19800,'x','applied')`,
        [randomUUID(), invI],
      )
      await refuse2(await apply(G.id, {}, 1), 422, 'AMOUNT_EXCEEDS')
      // A debit is applied on the same two approvals.
      const E = await g(await mk({ kind: 'debit', invoice: invI, amount: 700, reason: 'Late fee' }))
      await vote(E.id, mgr, 'manager')
      await vote(E.id, sa, 'super')
      assert.equal((await g(await apply(E.id, {}, 1))).state, 'applied')
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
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
      await run(
        `delete from audit_event where target in (select id from dispatch where job in ${jobs})`,
        [L.vehicles],
      )
      await run('delete from diagnosis where work=any($1)', [L.works])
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
  },
)
