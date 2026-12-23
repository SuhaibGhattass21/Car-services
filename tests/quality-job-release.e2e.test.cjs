require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'job release: a finished job without custody is released after QC and settlement',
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
      const ops = await account('staff', [['post_jobs_id_release', 'organization']]),
        lim = await account('staff', [['post_jobs_id_release', 'assigned']]),
        reader = await account('staff', [['get_custodies', 'organization']]),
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
      const base = url.replace('/requests', '/jobs')
      const release = (id, u = ops, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${base}/${id}/release`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
            ...(o.match === null ? {} : { 'if-match': `"${o.match ?? 1}"` }),
          },
          body: o.body === undefined ? undefined : JSON.stringify(o.body),
        })
      }
      const refuse2 = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const g = (r) => r.json()
      const rowOf = async (id) => (await q.query('select * from job where id=$1', [id])).rows[0]
      const mkjob = (o = {}) => job({ coordinator: lim.id, ...o })
      const holdOf = (j) =>
        q.query(
          `insert into job_hold(id,request,job,department,reason,next_action,opened) values($1,$2,$3,$4,'r','n',now())`,
          [randomUUID(), j.req, j.id, dept],
        )
      const invoiceOf = (j, state) =>
        q.query(
          `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state) values($1,$2,1,$3,'EGP',0,0,100,$4)`,
          [randomUUID(), 'I' + randomUUID().slice(0, 12), j.id, state],
        )
      const exceptionOf = async (w, state) => {
        const rep = (
          await q.query('select id from qc_report where work=$1 order by created_at desc limit 1', [w])
        ).rows[0].id
        await q.query(
          `insert into release_exception(id,report,findings,owner,state,accepted) values($1,$2,'f',$3,$4,$5)`,
          [randomUUID(), rep, cust.id, state, state === 'accepted' ? new Date() : null],
        )
      }
      const stays = async (id, state) => assert.equal((await rowOf(id)).state, state)

      // Validation and access
      const J = await mkjob()
      await work(J, 'completed', [['pass', false, 5]])
      assert.equal((await release(J.id, null)).status, 401)
      assert.equal((await release(J.id, ops, { nokey: true })).status, 400)
      assert.equal((await release(J.id, ops, { match: null })).status, 400)
      assert.equal((await release(J.id, ops, { match: 'x' })).status, 400)
      assert.equal((await release('nope')).status, 400)
      assert.equal((await release(J.id, ops, { body: { x: 1 } })).status, 400)
      for (const u of [nobody, cust, reader]) assert.equal((await release(J.id, u)).status, 403)
      const O = await job({ coordinator: nobody.id })
      await work(O, 'completed', [['pass', false, 5]])
      await refuse2(await release(O.id, lim), 404, 'NOT_FOUND')
      await refuse2(await release(randomUUID()), 404, 'NOT_FOUND')
      await refuse2(await release(J.id, ops, { match: 9 }), 412, 'STALE_VERSION')
      await stays(J.id, 'active')

      // Job states and custody
      for (const state of ['confirmed', 'released', 'closed', 'terminated']) {
        const x = await mkjob({ state })
        await work(x, 'completed', [['pass', false, 5]])
        await refuse2(await release(x.id), 409, 'JOB_NOT_RELEASABLE')
        await stays(x.id, state)
      }
      const C = await mkjob({ vehicle: await newVehicle(), custody: 'held' })
      await work(C, 'completed', [['pass', false, 5]])
      await refuse2(await release(C.id), 409, 'CUSTODY_REQUIRES_RETURN')
      await stays(C.id, 'active')

      // Work, reports, holds and money
      const N = await mkjob()
      await refuse2(await release(N.id), 422, 'NO_COMPLETED_WORK')
      const N2 = await mkjob()
      await work(N2, 'cancelled', [])
      await refuse2(await release(N2.id), 422, 'NO_COMPLETED_WORK')
      const W = await mkjob()
      await work(W, 'completed', [['pass', false, 5]])
      await work(W, 'in_progress', [])
      await holdOf(W)
      await refuse2(await release(W.id), 422, 'OPEN_WORK')
      const Q1 = await mkjob()
      await work(Q1, 'completed', [])
      await refuse2(await release(Q1.id), 422, 'QC_PENDING')
      const Q2 = await mkjob()
      await work(Q2, 'completed', [['fail', true, 5]])
      await refuse2(await release(Q2.id), 422, 'QC_PENDING')
      const Q3 = await mkjob()
      await work(Q3, 'completed', [['pass', true, 5]])
      await refuse2(await release(Q3.id), 422, 'QC_PENDING')
      const Q4 = await mkjob(),
        q4 = await work(Q4, 'completed', [['fail', true, 5]])
      await exceptionOf(q4, 'pending')
      await refuse2(await release(Q4.id), 422, 'QC_PENDING')
      const H = await mkjob()
      await work(H, 'completed', [['pass', false, 5]])
      await holdOf(H)
      await refuse2(await release(H.id), 422, 'OPEN_HOLD')
      for (const state of ['draft', 'issued']) {
        const B = await mkjob()
        await work(B, 'completed', [['pass', false, 5]])
        await invoiceOf(B, state)
        await refuse2(await release(B.id), 422, 'OPEN_BALANCE')
        await stays(B.id, 'active')
      }
      const P = await mkjob()
      await work(P, 'completed', [['pass', false, 5]])
      await q.query(
        `insert into payment(id,request,job,method,amount,currency,payer,received,state) values($1,$2,$3,'cash',100,'EGP','p',now(),'pending')`,
        [randomUUID(), P.req, P.id],
      )
      await refuse2(await release(P.id), 422, 'OPEN_BALANCE')
      for (const x of [W, Q1, Q2, Q3, Q4, H, N, N2, P]) await stays(x.id, 'active')
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where action='job_release' and actor=any($1)`,
            [made],
          )
        ).rows[0].n,
        0,
      )

      // Release
      const key = randomUUID()
      const r1 = await release(J.id, ops, { key })
      assert.equal(r1.headers.get('etag'), '"2"')
      const a = await g(r1)
      assert.deepEqual([a.id, a.version, a.state, a.related], [J.id, 2, 'released', [J.req]])
      assert.deepEqual(await g(await release(J.id, ops, { key })), a)
      await refuse2(await release(O.id, ops, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      const rj = await rowOf(J.id)
      assert.deepEqual([rj.state, rj.version, rj.closed_at], ['released', 2, null])
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where action='job_release' and target=$1`,
            [J.id],
          )
        ).rows[0].n,
        1,
      )
      await refuse2(await release(J.id, ops, { match: 2 }), 409, 'JOB_NOT_RELEASABLE')
      // Ready jobs, conditional reports, settled invoices, ended work and accepted exceptions all pass.
      const S = await mkjob({ state: 'ready' })
      await work(S, 'completed', [['conditional', false, 5]])
      await work(S, 'cancelled', [])
      await invoiceOf(S, 'settled')
      await invoiceOf(S, 'superseded')
      assert.equal((await release(S.id, lim)).status, 200)
      const E = await mkjob(),
        e1 = await work(E, 'completed', [['fail', true, 5]])
      await exceptionOf(e1, 'accepted')
      assert.equal((await release(E.id)).status, 200)
      // Only the latest report counts.
      const R = await mkjob()
      await work(R, 'completed', [
        ['fail', true, 20],
        ['pass', false, 5],
      ])
      assert.equal((await release(R.id)).status, 200)
      for (const x of [S, E, R]) await stays(x.id, 'released')
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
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
