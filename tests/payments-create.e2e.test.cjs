require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'payments create: customers, Finance, cashiers and collectors report money, pending until Finance verifies',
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
      const all = await account('staff', [['post_payments', 'organization']]),
        dep = await account('staff', [['post_payments', 'department']]),
        mine = await account('staff', [['post_payments', 'own']]),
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
      const post = (body, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(url.replace('/requests', '/payments'), {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
          },
          body: JSON.stringify(body),
        })
      }
      const paymentsOf = async (request) =>
        (
          await q.query(
            `select id,job,method,amount::int amount,currency,payer,receiver,transaction_ref,proof,state,received from payment where request=$1 order by created_at`,
            [request],
          )
        ).rows
      // A role that can review payments receives the task.
      const reviewDept = randomUUID(),
        reviewRole = randomUUID()
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'o','O',true)`,
        [reviewDept, 'd' + tag],
      )
      depts.push(reviewDept)
      roles.push(reviewRole)
      await q.query(`insert into role(id,code,department,label,active) values($1,$2,$3,'x',true)`, [
        reviewRole,
        'a' + tag,
        reviewDept,
      ])
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,'post_payments_id_verify','organization',true)`,
        [randomUUID(), reviewRole],
      )
      const now = () => new Date(Date.now() - 1000).toISOString()
      const rq1 = await req(owner.id, 'fees'),
        rq2 = await req(other.id, 'fees')
      const body = (request, o = {}) => ({
        request,
        method: 'instapay',
        amount: 10000,
        payer: ' Ahmed ',
        transaction_ref: 'TX-' + randomUUID().slice(0, 8),
        received: now(),
        ...o,
      })
      const ownerProof = () => asset({ owner: owner.p })

      // Access and shape.
      assert.equal((await post(body(rq1), null)).status, 401)
      assert.equal((await post(body(rq1, { proof: await ownerProof() }), nobody)).status, 403)
      assert.equal(
        (await post(body(rq1, { proof: await ownerProof() }), owner, { nokey: true })).status,
        400,
      )
      const full = body(rq1, { proof: randomUUID() })
      for (const bad of [
        {},
        [],
        { ...full, request: 'nope' },
        { ...full, request: undefined },
        { ...full, method: 'card' },
        { ...full, amount: 0 },
        { ...full, amount: -1 },
        { ...full, amount: 1.5 },
        { ...full, amount: '5' },
        { ...full, payer: ' ' },
        { ...full, payer: undefined },
        { ...full, received: 'yesterday' },
        { ...full, received: undefined },
        { ...full, transaction_ref: ' ' },
        { ...full, transaction_ref: undefined },
        { ...full, proof: undefined },
        { ...full, proof: 'nope' },
        { ...full, job: 'nope' },
        { ...full, extra: 1 },
      ])
        assert.equal((await post(bad, owner)).status, 400, JSON.stringify(bad).slice(0, 90))

      // The customer pays their own request by transfer.
      await refuse(
        await post(body(rq1, { method: 'cash', proof: undefined, transaction_ref: undefined }), owner),
        403,
        'CASH_RESTRICTED',
      )
      await refuse(await post(body(rq2, { proof: await ownerProof() }), owner), 404, 'NOT_FOUND')
      await refuse(
        await post(body(randomUUID(), { proof: await ownerProof() }), owner),
        404,
        'NOT_FOUND',
      )
      for (const state of ['declined', 'cancelled'])
        await refuse(
          await post(body(await req(owner.id, state), { proof: await ownerProof() }), owner),
          409,
          'REQUEST_CLOSED',
        )
      await refuse(
        await post(
          body(rq1, {
            proof: await ownerProof(),
            received: new Date(Date.now() + 3_600_000).toISOString(),
          }),
          owner,
        ),
        422,
        'INVALID_RECEIVED',
      )
      await refuse(
        await post(body(rq1, { proof: await ownerProof(), job: (await job()).id }), owner),
        422,
        'INVALID_JOB',
      )
      for (const proof of [
        await asset({ owner: owner.p, state: 'pending' }),
        await asset({ owner: owner.p, state: 'quarantined' }),
        await asset({ owner: other.p }),
        await asset(),
        randomUUID(),
      ])
        await refuse(await post(body(rq1, { proof }), owner), 422, 'INVALID_ASSET')
      assert.deepEqual(await paymentsOf(rq1), [], 'a refusal records nothing')

      const proof = await ownerProof(),
        sent = body(rq1, { proof }),
        key = randomUUID()
      const ok = await post(sent, owner, { key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual([receipt.version, receipt.state, receipt.related], [1, 'pending', [rq1, proof]])
      assert.equal(ok.headers.get('etag'), '"1"')
      const [p] = await paymentsOf(rq1)
      assert.deepEqual(
        [
          p.id,
          p.method,
          p.amount,
          p.currency,
          p.payer,
          p.transaction_ref,
          p.proof,
          p.state,
          p.receiver,
          p.job,
        ],
        [
          receipt.id,
          'instapay',
          10000,
          'EGP',
          'Ahmed',
          sent.transaction_ref,
          proof,
          'pending',
          null,
          null,
        ],
      )
      assert.equal(p.received.toISOString(), sent.received)
      const task = (await q.query(`select * from task where target=$1`, [p.id])).rows[0]
      assert.deepEqual(
        [task.request, task.kind, task.target_type, task.state, task.role, task.department],
        [rq1, 'payment_review', 'payment', 'queued', reviewRole, reviewDept],
      )
      assert.equal(
        (
          await q.query(
            `select 1 from audit_event where target=$1 and action='payment_create' and actor=$2`,
            [p.id, owner.p],
          )
        ).rowCount,
        1,
      )
      assert.deepEqual(await (await post(sent, owner, { key })).json(), receipt, 'replay')
      await refuse(await post({ ...sent, amount: 10001 }, owner, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      assert.equal((await paymentsOf(rq1)).length, 1)
      await refuse(await post(body(rq1, { proof }), owner), 422, 'INVALID_ASSET')

      // Staff record money for requests they reach. Cash needs no proof.
      const cash = { request: rq1, method: 'cash', amount: 2500, payer: 'Walk-in', received: now() }
      const c1 = await post(cash, all)
      assert.equal(c1.status, 200, JSON.stringify(await c1.clone().json()))
      const [, cp] = await paymentsOf(rq1)
      assert.deepEqual(
        [cp.method, cp.receiver, cp.proof, cp.transaction_ref, cp.state],
        ['cash', all.id, null, null, 'pending'],
      )
      // A job given must belong to the request.
      const jb = await job()
      const withJob = await post({ ...cash, request: jb.req, job: jb.id }, all)
      assert.equal(withJob.status, 200, JSON.stringify(await withJob.clone().json()))
      assert.equal((await paymentsOf(jb.req))[0].job, jb.id)
      assert.deepEqual((await withJob.json()).related, [jb.req, jb.id])
      // Reach decides which requests.
      await refuse(await post(cash, dep), 404, 'NOT_FOUND')
      const mineReq = await req(owner.id, 'fees', { creator: mine.p })
      assert.equal((await post({ ...cash, request: mineReq }, mine)).status, 200)
      await refuse(await post({ ...cash, request: rq2 }, mine), 404, 'NOT_FOUND')

      // Without a role that can review, money is not taken into a queue nobody reads.
      await q.query(`update role set active=false where id=$1`, [reviewRole])
      await refuse(await post(cash, all), 503, 'NO_REVIEWER')
      await q.query(`update role set active=true where id=$1`, [reviewRole])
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
