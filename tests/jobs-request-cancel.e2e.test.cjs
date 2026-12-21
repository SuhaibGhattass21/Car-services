require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'request cancel: an open request is cancelled by its owner or Operations before a job exists',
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
      const all = await account('staff', [['post_requests_id_cancel', 'organization']]),
        dep = await account('staff', [['post_requests_id_cancel', 'department']]),
        mine = await account('staff', [['post_requests_id_cancel', 'own']]),
        nobody = await account('staff'),
        owner = await account('customer'),
        other = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
      const cancel = (id, body, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url}/${id}/cancel`, {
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
      const body = { reason: ' Changed my mind ' }
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const stateOf = async (id) =>
        (await q.query('select state,version from request where id=$1', [id])).rows[0]
      const a = await req(owner.id)

      // Access and shape.
      assert.equal((await cancel(a, body, null)).status, 401)
      assert.equal((await cancel(a, body, nobody)).status, 403)
      assert.equal((await cancel(a, body, owner, { nokey: true })).status, 400)
      assert.equal((await cancel(a, body, owner, { match: null })).status, 400)
      assert.equal((await cancel('nope', body, owner)).status, 400)
      for (const bad of [
        {},
        { reason: '' },
        { reason: ' ' },
        { reason: 5 },
        { reason: 'x'.repeat(1001) },
        { reason: 'x', extra: 1 },
      ])
        assert.equal((await cancel(a, bad, owner)).status, 400, JSON.stringify(bad).slice(0, 60))
      await refuse(await cancel(randomUUID(), body, owner), 404, 'NOT_FOUND')
      await refuse(await cancel(a, body, other), 404, 'NOT_FOUND')
      await refuse(await cancel(await req(null), body, owner), 404, 'NOT_FOUND')
      await refuse(await cancel(a, body, dep), 404, 'NOT_FOUND')
      await refuse(await cancel(a, body, owner, { match: 4 }), 412, 'STALE_VERSION')
      for (const state of ['declined', 'cancelled'])
        await refuse(await cancel(await req(owner.id, state), body, owner), 409, 'REQUEST_CLOSED')
      assert.deepEqual(await stateOf(a), { state: 'submitted', version: 1 }, 'a refusal changes nothing')

      // A request with a job is not cancelled here.
      const withJob = await job({ coordinator: all.id })
      await q.query(`update request set owner=$2,state='fees' where id=$1`, [withJob.req, owner.id])
      await refuse(await cancel(withJob.req, body, owner), 409, 'JOB_EXISTS')
      assert.equal((await stateOf(withJob.req)).state, 'fees')
      // A confirmed request is not cancelled here either.
      await refuse(await cancel(await req(owner.id, 'confirmed'), body, owner), 409, 'REQUEST_CLOSED')

      // The owner cancels. A visit that was planned is cancelled with it.
      const ap = randomUUID()
      await q.query(
        `insert into appointment(id,request,method,requested,location,capacity,state) values($1,$2,'pickup',now()+interval '2 day','x','pending','requested')`,
        [ap, a],
      )
      const done = await req(owner.id, 'held')
      await q.query(
        `insert into appointment(id,request,method,requested,location,capacity,state) values($1,$2,'pickup',now()+interval '2 day','x','pending','completed')`,
        [randomUUID(), done],
      )
      const key = randomUUID()
      const ok = await cancel(a, body, owner, { key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual(
        [receipt.id, receipt.version, receipt.state, receipt.related],
        [a, 2, 'cancelled', []],
      )
      assert.equal(ok.headers.get('etag'), '"2"')
      assert.deepEqual(await stateOf(a), { state: 'cancelled', version: 2 })
      assert.equal(
        (await q.query('select state from appointment where id=$1', [ap])).rows[0].state,
        'cancelled',
      )
      const audit = (
        await q.query(
          `select reason,before_data,after_data from audit_event where target=$1 and action='request_cancel'`,
          [a],
        )
      ).rows
      assert.equal(audit.length, 1)
      assert.deepEqual(
        [audit[0].reason, audit[0].before_data.state, audit[0].after_data.by],
        ['Changed my mind', 'submitted', 'customer'],
      )
      assert.deepEqual(await (await cancel(a, body, owner, { key, match: 1 })).json(), receipt, 'replay')
      await refuse(await cancel(a, { reason: 'Other' }, owner, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      await refuse(await cancel(a, body, owner, { match: 2 }), 409, 'REQUEST_CLOSED')
      assert.equal((await stateOf(a)).version, 2)
      // A finished visit stays as it was.
      assert.equal((await cancel(done, body, owner)).status, 200)
      assert.equal(
        (await q.query(`select state from appointment where request=$1`, [done])).rows[0].state,
        'completed',
      )

      // Operations: by reach.
      for (const state of ['review', 'fees', 'held']) {
        const x = await req(owner.id, state, { creator: mine.p })
        const r = await cancel(x, { reason: 'Customer asked by phone' }, all)
        assert.equal(r.status, 200, state + JSON.stringify(await r.clone().json()))
        assert.equal((await stateOf(x)).state, 'cancelled')
      }
      const c = await req(owner.id, 'fees', { creator: mine.p })
      for (const u of [dep, other]) await refuse(await cancel(c, body, u), 404, 'NOT_FOUND')
      const viaOwn = await cancel(c, body, mine)
      assert.equal(viaOwn.status, 200, JSON.stringify(await viaOwn.clone().json()))
      assert.equal(
        (
          await q.query(
            `select by_staff from (select after_data->>'by' by_staff from audit_event where actor=$1 and action='request_cancel') t`,
            [mine.p],
          )
        ).rows[0].by_staff,
        'staff',
      )
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from audit_event where action=$1 and actor=any($2)', ['request_cancel', made])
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
