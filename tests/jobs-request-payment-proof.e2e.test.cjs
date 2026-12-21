require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const {
  SignedCapabilities,
} = require('../dist/modules/identity/infrastructure/adapters/signed-capabilities.adapter')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'payment proof: a verified guest reports the deposit transfer and Finance review is queued',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'rp' + randomBytes(4).toString('hex'),
      dept = randomUUID(),
      deptB = randomUUID(),
      policy = randomUUID(),
      reviewDept = randomUUID(),
      made = [],
      keys = [],
      roles = [],
      L = {
        lookups: [],
        assets: [],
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
      const finance = await account('staff'),
        all = await account('staff', [['post_requests_id_payment_proof', 'organization']]),
        dep = await account('staff', [['post_requests_id_payment_proof', 'department']]),
        mine = await account('staff', [['post_requests_id_payment_proof', 'own']]),
        nobody = await account('staff'),
        owner = await account('customer'),
        other = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
      const post = (id, body, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url}/${id}/payment-proof`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(o.cap ? { 'x-request-capability': o.cap } : {}),
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
            ...(o.match === null ? {} : { 'if-match': `"${o.match ?? 1}"` }),
          },
          body: JSON.stringify(body),
        })
      }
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
      const caps = new SignedCapabilities()
      const stateOf = async (id) =>
        (await q.query('select state,version from request where id=$1', [id])).rows[0]
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      // A clean file this guest uploaded for the request.
      const asset = async (request, o = {}) => {
        const id = randomUUID()
        L.assets.push(id)
        await q.query(
          `insert into asset(id,object_key,media_type,bytes,checksum,state,owner) values($1,$2,'image/jpeg',10,'c',$3,$4)`,
          [id, 'k/' + id, o.state ?? 'clean', o.owner ?? null],
        )
        if (request)
          await q.query(
            `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'request',$3,'payment','operations')`,
            [randomUUID(), id, request],
          )
        return id
      }
      // A request in fees whose initial offer the guest accepted.
      const ready = async (deposit = 10000, o = {}) => {
        const id = await req(null, o.state ?? 'fees')
        if (deposit !== null)
          await q.query(
            `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state)
 values($1,$2,1,'initial',50000,$3,$4,$5,'accepted')`,
            [randomUUID(), id, deposit, policy, finance.id],
          )
        return id
      }
      const proof = async (id, o = {}) => ({
        amount: 10000,
        transaction_ref: ' IP-' + id.slice(0, 8) + ' ',
        proof: await asset(id),
        ...o,
      })
      const paymentsOf = async (id) =>
        (
          await q.query(
            `select id,method,amount::int amount,currency,payer,transaction_ref,proof,state,receiver,verifier from payment where request=$1 order by created_at`,
            [id],
          )
        ).rows

      // Reviewer role for the task.
      const reviewRole = randomUUID()
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'o','O',true)`,
        [reviewDept, 'd' + tag],
      )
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

      const a = await ready()
      const cap = caps.issue(a).capability
      const body = await proof(a)

      // Access and shape.
      assert.equal((await post(a, body, null)).status, 401, 'no capability')
      assert.equal((await post(a, body, null, { cap: 'junk' })).status, 401)
      assert.equal((await post(a, body, null, { cap: cap.slice(0, -2) + 'xx' })).status, 401)
      assert.equal(
        (await post(a, body, null, { cap: caps.issue(await ready()).capability })).status,
        401,
      )
      assert.equal(
        (
          await post(a, body, null, {
            cap: new SignedCapabilities(() => Date.now() - 3 * 3600_000).issue(a).capability,
          })
        ).status,
        401,
        'expired',
      )
      assert.equal(
        (await post(a, body, owner, { cap })).status,
        200,
        'a session is not needed or harmful',
      )
      await q.query(`delete from payment where request=$1`, [a])
      await q.query(`delete from task where request=$1`, [a])
      assert.equal((await post(a, body, null, { cap, nokey: true })).status, 400)
      assert.equal((await post(a, body, null, { cap, match: null })).status, 400)
      assert.equal((await post('nope', body, null, { cap })).status, 400)
      for (const bad of [
        {},
        [],
        { ...body, amount: undefined },
        { ...body, amount: 0 },
        { ...body, amount: -5 },
        { ...body, amount: 10.5 },
        { ...body, amount: '10000' },
        { ...body, transaction_ref: ' ' },
        { ...body, transaction_ref: undefined },
        { ...body, transaction_ref: 'x'.repeat(101) },
        { ...body, proof: 'nope' },
        { ...body, proof: undefined },
        { ...body, extra: 1 },
      ])
        assert.equal((await post(a, bad, null, { cap })).status, 400, JSON.stringify(bad).slice(0, 80))
      // Request, version and state.
      const gone = randomUUID()
      await refuse(await post(gone, body, null, { cap: caps.issue(gone).capability }), 404, 'NOT_FOUND')
      await refuse(await post(a, body, null, { cap, match: 4 }), 412, 'STALE_VERSION')
      for (const state of ['submitted', 'review', 'held', 'confirmed', 'declined', 'cancelled']) {
        const x = await ready(10000, { state })
        await refuse(
          await post(x, await proof(x), null, { cap: caps.issue(x).capability }),
          409,
          'INVALID_STATE',
        )
      }
      // The offer and the amount.
      const noOffer = await ready(null)
      await refuse(
        await post(noOffer, await proof(noOffer), null, { cap: caps.issue(noOffer).capability }),
        409,
        'OFFER_NOT_ACCEPTED',
      )
      const published = await req(null, 'fees')
      await q.query(
        `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,1,'initial',50000,10000,$3,$4,'published')`,
        [randomUUID(), published, policy, finance.id],
      )
      await refuse(
        await post(published, await proof(published), null, { cap: caps.issue(published).capability }),
        409,
        'OFFER_NOT_ACCEPTED',
      )
      const free = await ready(0)
      await refuse(
        await post(free, await proof(free), null, { cap: caps.issue(free).capability }),
        409,
        'NO_DEPOSIT_DUE',
      )
      await refuse(await post(a, { ...body, amount: 9999 }, null, { cap }), 422, 'AMOUNT_MISMATCH')
      await refuse(await post(a, { ...body, amount: 10001 }, null, { cap }), 422, 'AMOUNT_MISMATCH')
      // The proof file.
      const used = await ready()
      for (const [label, proofId] of [
        ['pending', await asset(used, { state: 'pending' })],
        ['quarantined', await asset(used, { state: 'quarantined' })],
        ['owned', await asset(used, { owner: owner.p })],
        ['unattached', await asset(null)],
        ['another request', await asset(a)],
        ['unknown', randomUUID()],
      ])
        await refuse(
          await post(used, { ...body, proof: proofId }, null, { cap: caps.issue(used).capability }),
          422,
          'INVALID_ASSET',
        )
      assert.deepEqual(await paymentsOf(a), [], 'a refusal records nothing')
      assert.equal((await stateOf(a)).version, 1)

      // No Finance role yet: the proof is not accepted into a queue nobody reads.
      await q.query(`update role set active=false where id=$1`, [reviewRole])
      await refuse(await post(a, body, null, { cap }), 503, 'NO_REVIEWER')
      assert.deepEqual(await paymentsOf(a), [])
      await q.query(`update role set active=true where id=$1`, [reviewRole])

      // A valid proof records a pending InstaPay payment and queues Finance review.
      const key = randomUUID()
      const ok = await post(a, body, null, { cap, key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual(
        [receipt.version, receipt.state, receipt.related],
        [1, 'pending', [a, body.proof]],
      )
      assert.equal(ok.headers.get('etag'), '"1"')
      const [pay] = await paymentsOf(a)
      assert.deepEqual(
        [
          pay.id,
          pay.method,
          pay.amount,
          pay.currency,
          pay.payer,
          pay.transaction_ref,
          pay.proof,
          pay.state,
        ],
        [receipt.id, 'instapay', 10000, 'EGP', 'G', body.transaction_ref.trim(), body.proof, 'pending'],
      )
      assert.deepEqual([pay.receiver, pay.verifier], [null, null])
      const task = (await q.query(`select * from task where target=$1`, [pay.id])).rows[0]
      assert.deepEqual(
        [task.request, task.kind, task.target_type, task.state, task.role, task.department, task.owner],
        [a, 'payment_review', 'payment', 'queued', reviewRole, reviewDept, null],
      )
      assert.equal(
        (
          await q.query(`select 1 from audit_event where target=$1 and action='payment_proof_submit'`, [
            pay.id,
          ])
        ).rowCount,
        1,
      )
      assert.deepEqual(await stateOf(a), { state: 'fees', version: 1 }, 'the request is unchanged')
      assert.deepEqual(
        await (await post(a, body, null, { cap, key, match: 1 })).json(),
        receipt,
        'replay',
      )
      await refuse(
        await post(a, { ...body, amount: 10001 }, null, { cap, key }),
        409,
        'IDEMPOTENCY_CONFLICT',
      )
      assert.equal((await paymentsOf(a)).length, 1)

      // One proof at a time: pending or verified blocks another, a rejected one may be replaced.
      const second = await proof(a)
      await refuse(await post(a, second, null, { cap }), 409, 'PAYMENT_EXISTS')
      await q.query(`update payment set state='verified',verified=now(),verifier=$2 where id=$1`, [
        pay.id,
        finance.id,
      ])
      await refuse(await post(a, second, null, { cap }), 409, 'PAYMENT_EXISTS')
      await q.query(
        `update payment set state='rejected',verified=null,verifier=null,rejection='blurry' where id=$1`,
        [pay.id],
      )
      await refuse(await post(a, { ...second, proof: body.proof }, null, { cap }), 422, 'INVALID_ASSET')
      const again = await post(a, second, null, { cap })
      assert.equal(again.status, 200, JSON.stringify(await again.clone().json()))
      assert.deepEqual(
        (await paymentsOf(a)).map((p) => p.state),
        ['rejected', 'pending'],
      )
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const rq = `(select id from request where vehicle=any($1))`
      await run(`delete from task where request in ${rq}`, [L.vehicles])
      await run(
        `delete from audit_event where action='payment_proof_submit' and (after_data->>'request')::uuid in ${rq}`,
        [L.vehicles],
      )
      await run(
        `delete from audit_event where target in (select id from payment where request in ${rq})`,
        [L.vehicles],
      )
      await run(`delete from payment where request in ${rq}`, [L.vehicles])
      await run(`delete from fee_offer where request in ${rq}`, [L.vehicles])
      await run('delete from attachment where asset=any($1)', [L.assets])
      await run('delete from asset where id=any($1)', [L.assets])
      await run('delete from audit_event where action=$1 and actor=any($2)', [
        'payment_proof_submit',
        made,
      ])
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
      await run('delete from policy where family=$1', ['f' + tag])
      await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
      await run('delete from dedup where key=any($1)', [keys])
      await run('delete from staff_role where role=any($1)', [roles])
      await run('delete from grant_rule where role=any($1)', [roles])
      await run('delete from session_record where actor=any($1)', [made])
      await run('delete from customer where actor=any($1)', [made])
      await run('delete from staff where actor=any($1)', [made])
      await run('delete from principal where id=any($1)', [made])
      await run('delete from role where id=any($1)', [roles])
      await run('delete from department where id=$1', [reviewDept])
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
    }
  },
)
