require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'request conversion: Operations and Finance see whether a request can become a job and what blocks it',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'rp' + randomBytes(4).toString('hex'),
      dept = randomUUID(),
      deptB = randomUUID(),
      policy = randomUUID(),
      made = [],
      keys = [],
      districts = [],
      depts = [],
      roles = [],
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
          ['get_requests_id_conversion', 'organization'],
          ['post_requests_id_confirm', 'organization'],
        ]),
        dep = await account('staff', [['get_requests_id_conversion', 'department']]),
        mine = await account('staff', [['get_requests_id_conversion', 'own']]),
        nobody = await account('staff'),
        fin = await account('staff', [['get_requests_id_conversion', 'organization']]),
        owner = await account('customer'),
        other = await account('customer')
      const decider = (code) => ({ code })
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
      const read = (id, u) =>
        fetch(`${url}/${id}/conversion`, {
          headers: u ? { authorization: 'Bearer ' + u.token } : {},
        })
      const confirm = (id, u) => {
        const key = randomUUID()
        keys.push(key)
        return fetch(`${url}/${id}/confirm`, {
          method: 'POST',
          headers: { authorization: 'Bearer ' + u.token, 'idempotency-key': key, 'if-match': '"1"' },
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
      const s1 = await newService(),
        s2 = await newService()
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
        return x
      }
      const stateOf = async (id) =>
        (await q.query('select state,version from request where id=$1', [id])).rows[0]
      const offers = [],
        pays = []
      // A request that is ready to convert. Options switch one gate off.
      const ready = async (o = {}) => {
        const id = await req(owner.id, o.state ?? 'fees', { creator: o.creator })
        await q.query(`update request set verified_at=$2,verification=$3,vehicle=$4 where id=$1`, [
          id,
          o.unverified ? null : new Date(),
          o.unverified ? 'pending' : 'otp',
          vehicle,
        ])
        if (!o.noitems)
          for (const sv of [s1, s2])
            await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
              randomUUID(),
              id,
              sv,
            ])
        const offer = randomUUID()
        offers.push(offer)
        if (!o.nooffer)
          await q.query(
            `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state)
 values($1,$2,1,'initial',20000,$3,$4,$5,$6)`,
            [offer, id, o.deposit ?? 0, policy, all.id, o.offer ?? 'accepted'],
          )
        for (const [amount, state] of o.payments ?? []) {
          const pay = randomUUID()
          pays.push(pay)
          await q.query(
            `insert into payment(id,request,method,amount,currency,payer,received,state,verifier,verified)
 values($1,$2,'cash',$3,'EGP','p',now(),$4,$5,$6)`,
            [
              pay,
              id,
              amount,
              state,
              state === 'verified' ? all.id : null,
              state === 'verified' ? new Date() : null,
            ],
          )
        }
        return { id, offer }
      }
      const jobsOf = async (id) => (await q.query('select id from job where request=$1', [id])).rows
      const seen = async (id, u = all) => {
        const r = await read(id, u)
        assert.equal(r.status, 200, JSON.stringify(await r.clone().json()))
        assert.equal(r.headers.get('cache-control'), 'no-store')
        return r.json()
      }

      // Access and shape.
      const a = await ready()
      assert.equal((await read(a.id, null)).status, 401)
      assert.equal((await read(a.id, nobody)).status, 403)
      assert.equal((await read(a.id, owner)).status, 403)
      assert.equal((await read('nope', all)).status, 400)
      await refuse(await read(randomUUID(), all), 404, 'NOT_FOUND')
      await refuse(await read(a.id, dep), 404, 'NOT_FOUND')

      // Ready: no blockers, and a read changes nothing.
      assert.deepEqual(await seen(a.id), { id: a.id, state: 'fees', blockers: [] })
      assert.deepEqual(await seen(a.id, fin), { id: a.id, state: 'fees', blockers: [] })
      assert.deepEqual(await stateOf(a.id), { state: 'fees', version: 1 })

      // Each gate is named, in a fixed order, and nothing about money is shown.
      const blockers = async (o) => (await seen((await ready(o)).id)).blockers
      assert.deepEqual(await blockers({ state: 'review' }), ['not_accepted'])
      assert.deepEqual(await blockers({ state: 'submitted' }), ['not_accepted'])
      assert.deepEqual(await blockers({ state: 'confirmed' }), ['not_accepted'])
      assert.deepEqual(await blockers({ state: 'declined' }), ['request_closed'])
      assert.deepEqual(await blockers({ state: 'cancelled' }), ['request_closed'])
      assert.deepEqual(await blockers({ unverified: true }), ['contact_unverified'])
      assert.deepEqual(await blockers({ noitems: true }), ['no_services'])
      assert.deepEqual(await blockers({ nooffer: true }), ['offer_not_accepted'])
      assert.deepEqual(await blockers({ offer: 'published' }), ['offer_not_accepted'])
      assert.deepEqual(await blockers({ deposit: 5000 }), ['deposit_unverified'])
      assert.deepEqual(await blockers({ deposit: 5000, payments: [[5000, 'pending']] }), [
        'deposit_unverified',
      ])
      assert.deepEqual(await blockers({ deposit: 5000, payments: [[2000, 'verified']] }), [
        'deposit_unverified',
      ])
      assert.deepEqual(
        await blockers({
          deposit: 5000,
          payments: [
            [2000, 'verified'],
            [3000, 'verified'],
          ],
        }),
        [],
      )
      assert.deepEqual(await blockers({ state: 'review', unverified: true, nooffer: true }), [
        'not_accepted',
        'contact_unverified',
        'offer_not_accepted',
      ])
      const partial = await ready({ deposit: 5000, payments: [[2000, 'verified']] })
      const text = JSON.stringify(await seen(partial.id))
      assert.doesNotMatch(text, /2000|5000|amount|deposit_amount|payer|proof/)
      assert.deepEqual(Object.keys(await seen(partial.id)).sort(), ['blockers', 'id', 'state'])

      // A newer revision that is not accepted blocks conversion again.
      const newer = await ready()
      await q.query(
        `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,2,'initial',30000,0,$3,$4,'draft')`,
        [randomUUID(), newer.id, policy, all.id],
      )
      assert.deepEqual((await seen(newer.id)).blockers, ['offer_not_accepted'])

      // The read agrees with confirm: no blockers means confirm works, and the job is then shown.
      const ok = await confirm(a.id, all)
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      for (const j of await jobsOf(a.id)) L.jobs.push(j.id)
      L.works.push(...receipt.related.slice(1))
      assert.deepEqual(await seen(a.id), {
        id: a.id,
        state: 'confirmed',
        job_id: receipt.id,
        blockers: [],
      })
      const blockedOne = await ready({ unverified: true })
      assert.equal((await confirm(blockedOne.id, all)).status, 409)
      assert.deepEqual((await seen(blockedOne.id)).blockers, ['contact_unverified'])

      // By reach.
      const c = await ready({ creator: mine.p })
      await refuse(await read(c.id, dep), 404, 'NOT_FOUND')
      assert.deepEqual(await seen(c.id, mine), { id: c.id, state: 'fees', blockers: [] })
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from audit_event where action=$1 and actor=any($2)', ['request_confirm', made])
      await run('delete from payment where request=any($1)', [L.requests])
      await run('delete from work_order where job in (select id from job where request=any($1))', [
        L.requests,
      ])
      await run('delete from job where request=any($1)', [L.requests])
      await run('delete from fee_offer where request=any($1)', [L.requests])
      await run('delete from task where request=any($1)', [L.requests])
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
      await run(
        'delete from request_item where request in (select id from request where vehicle=any($1))',
        [L.vehicles],
      )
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
      await run('delete from district where id=any($1)', [districts])
      await run('delete from department where id=any($1)', [depts])
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
    }
  },
)
