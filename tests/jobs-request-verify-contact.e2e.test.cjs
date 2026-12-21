require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'verify contact: staff record that a request contact was verified, by hand or by phone code',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'rp' + randomBytes(4).toString('hex'),
      dept = randomUUID(),
      deptB = randomUUID(),
      policy = randomUUID(),
      made = [],
      keys = [],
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
      const all = await account('staff', [['post_requests_id_verify_contact', 'organization']]),
        dep = await account('staff', [['post_requests_id_verify_contact', 'department']]),
        mine = await account('staff', [['post_requests_id_verify_contact', 'own']]),
        nobody = await account('staff'),
        owner = await account('customer'),
        other = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
      const post = (id, body, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url}/${id}/verify-contact`, {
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
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      // An emergency whose caller has not been verified yet.
      const mk = async (o = {}) => {
        const id = randomUUID()
        L.requests.push(id)
        await q.query(
          `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state,creator,verified_at)
 values($1,$2,'+201000000003','G',$3,$4,$5,$6,false,'x','addr','pickup',$7,$8,$9)`,
          [
            id,
            'R' + id.slice(0, 12),
            o.verification ?? 'pending',
            vehicle,
            o.channel ?? 'call_center',
            o.priority ?? 'emergency',
            o.state ?? 'submitted',
            o.creator ?? null,
            o.verified_at ?? null,
          ],
        )
        return id
      }
      const challenge = async (request, consumed) =>
        q.query(
          `insert into challenge(id,phone,purpose,target,code_hash,expires_at,attempts,consumed_at) values($1,'+201000000003','contact',$2,'h',now()+interval '1 hour',0,$3)`,
          [randomUUID(), request, consumed ? new Date() : null],
        )
      const rowOf = async (id) =>
        (await q.query('select state,verification,verified_at,version from request where id=$1', [id]))
          .rows[0]
      const manual = {
        method: 'manual',
        evidence: ' Spoke to the caller, confirmed plate and location ',
      }
      const a = await mk()

      // Access and shape.
      assert.equal((await post(a, manual, null)).status, 401)
      assert.equal((await post(a, manual, nobody)).status, 403)
      assert.equal((await post(a, manual, owner)).status, 403)
      assert.equal((await post(a, manual, all, { nokey: true })).status, 400)
      assert.equal((await post(a, manual, all, { match: null })).status, 400)
      assert.equal((await post('nope', manual, all)).status, 400)
      for (const bad of [
        {},
        [],
        { method: 'sms', evidence: 'x' },
        { method: 'manual' },
        { method: 'manual', evidence: ' ' },
        { method: 'manual', evidence: 5 },
        { method: 'manual', evidence: 'x'.repeat(1001) },
        { evidence: 'x' },
        { ...manual, extra: 1 },
      ])
        assert.equal((await post(a, bad, all)).status, 400, JSON.stringify(bad).slice(0, 80))
      await refuse(await post(randomUUID(), manual, all), 404, 'NOT_FOUND')
      await refuse(await post(a, manual, dep), 404, 'NOT_FOUND')
      await refuse(await post(a, manual, all, { match: 4 }), 412, 'STALE_VERSION')
      for (const state of ['confirmed', 'declined', 'cancelled'])
        await refuse(await post(await mk({ state }), manual, all), 409, 'INVALID_STATE')

      // Manual is for call-center emergencies only.
      for (const o of [{ channel: 'app' }, { channel: 'internal' }, { priority: 'scheduled' }])
        await refuse(await post(await mk(o), manual, all), 422, 'MANUAL_NOT_ALLOWED')
      assert.deepEqual((await rowOf(a)).verification, 'pending', 'a refusal changes nothing')

      // A manual verification marks the request verified and says who vouched, and why.
      const key = randomUUID()
      const ok = await post(a, manual, all, { key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual(
        [receipt.id, receipt.version, receipt.state, receipt.related],
        [a, 2, 'submitted', []],
      )
      assert.equal(ok.headers.get('etag'), '"2"')
      const rr = await rowOf(a)
      assert.deepEqual([rr.verification, rr.verified_at !== null, rr.version], ['manual', true, 2])
      const audit = (
        await q.query(
          `select actor,reason,before_data,after_data from audit_event where target=$1 and action='request_verify_contact'`,
          [a],
        )
      ).rows
      assert.equal(audit.length, 1)
      assert.deepEqual(
        [
          audit[0].actor,
          audit[0].reason,
          audit[0].before_data.verification,
          audit[0].after_data.verification,
        ],
        [all.p, 'Spoke to the caller, confirmed plate and location', 'pending', 'manual'],
      )
      // It activates no account.
      assert.equal(
        (await q.query('select count(*)::int n from customer where actor=any($1)', [[owner.p, other.p]]))
          .rows[0].n,
        2,
      )
      assert.deepEqual(await (await post(a, manual, all, { key, match: 1 })).json(), receipt, 'replay')
      await refuse(
        await post(a, { ...manual, evidence: 'other' }, all, { key }),
        409,
        'IDEMPOTENCY_CONFLICT',
      )
      await refuse(await post(a, manual, all, { match: 2 }), 409, 'ALREADY_VERIFIED')
      assert.equal((await rowOf(a)).version, 2)

      // A code can only be vouched for when one was entered for this request.
      const o1 = await mk({ channel: 'app', priority: 'scheduled' })
      await refuse(
        await post(o1, { method: 'otp', evidence: 'Read back by caller' }, all),
        422,
        'OTP_NOT_PROVEN',
      )
      await challenge(o1, false)
      await refuse(
        await post(o1, { method: 'otp', evidence: 'Read back by caller' }, all),
        422,
        'OTP_NOT_PROVEN',
      )
      await challenge(o1, true)
      assert.equal((await post(o1, { method: 'otp', evidence: 'Read back by caller' }, all)).status, 200)
      assert.equal((await rowOf(o1)).verification, 'otp')
      // Another request's code proves nothing here.
      const o2 = await mk({ channel: 'app', priority: 'scheduled' })
      await refuse(await post(o2, { method: 'otp', evidence: 'x' }, all), 422, 'OTP_NOT_PROVEN')

      // Reach decides who: a verified request stays verified.
      const c = await mk({ creator: mine.p })
      await refuse(await post(c, manual, dep), 404, 'NOT_FOUND')
      assert.equal((await post(c, manual, mine)).status, 200)
      for (const state of ['review', 'fees', 'held'])
        assert.equal((await post(await mk({ state }), manual, all)).status, 200, state)
      // A request marked pending but already stamped counts as verified only when the method is set.
      const odd = await mk({ verification: 'otp', verified_at: new Date() })
      await refuse(await post(odd, manual, all), 409, 'ALREADY_VERIFIED')
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from challenge where target=any($1)', [L.requests])
      await run('delete from audit_event where action=$1 and actor=any($2)', [
        'request_verify_contact',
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
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
    }
  },
)
