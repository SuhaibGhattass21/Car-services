require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'request appointments: the preferred visit time is recorded on an open request',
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
      const all = await account('staff', [['post_requests_id_appointments', 'organization']]),
        dep = await account('staff', [['post_requests_id_appointments', 'department']]),
        mine = await account('staff', [['post_requests_id_appointments', 'own']]),
        nobody = await account('staff'),
        owner = await account('customer'),
        other = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
      const add = (id, body, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url}/${id}/appointments`, {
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
      const day = (n) => new Date(Date.now() + n * 86400_000).toISOString()
      const body = { method: 'pickup', requested: day(2), location: ' Street 1 ' }
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const count = async (id) =>
        (await q.query('select count(*)::int n from appointment where request=$1', [id])).rows[0].n
      const a = await req(owner.id)

      // Access and shape.
      assert.equal((await add(a, body, null)).status, 401)
      assert.equal((await add(a, body, nobody)).status, 403)
      assert.equal((await add(a, body, owner, { nokey: true })).status, 400)
      assert.equal((await add(a, body, owner, { match: null })).status, 400)
      assert.equal((await add('nope', body, owner)).status, 400)
      for (const bad of [
        {},
        { ...body, method: 'tow' },
        { ...body, method: undefined },
        { ...body, requested: 'soon' },
        { ...body, requested: undefined },
        { ...body, location: ' ' },
        { ...body, location: undefined },
        { ...body, location: 'x'.repeat(501) },
        { ...body, extra: 1 },
      ])
        assert.equal((await add(a, bad, owner)).status, 400, JSON.stringify(bad).slice(0, 60))
      await refuse(
        await add(a, { ...body, requested: '2020-01-01T00:00:00Z' }, owner),
        422,
        'INVALID_TIME',
      )
      await refuse(await add(a, { ...body, requested: day(400) }, owner), 422, 'INVALID_TIME')
      await refuse(await add(randomUUID(), body, owner), 404, 'NOT_FOUND')
      await refuse(await add(a, body, other), 404, 'NOT_FOUND')
      await refuse(await add(await req(null), body, owner), 404, 'NOT_FOUND')
      await refuse(await add(a, body, dep), 404, 'NOT_FOUND')
      await refuse(await add(a, body, owner, { match: 4 }), 412, 'STALE_VERSION')
      for (const state of ['declined', 'cancelled'])
        await refuse(await add(await req(owner.id, state), body, owner), 409, 'REQUEST_CLOSED')
      assert.equal(await count(a), 0, 'a refusal changes nothing')

      // The owner records a preferred time.
      const key = randomUUID()
      const ok = await add(a, body, owner, { key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual([receipt.version, receipt.state, receipt.related], [1, 'requested', [a]])
      assert.equal(ok.headers.get('etag'), '"1"')
      const ap = (await q.query('select * from appointment where id=$1', [receipt.id])).rows[0]
      assert.deepEqual(
        [
          ap.request,
          ap.method,
          ap.requested.toISOString(),
          ap.location,
          ap.state,
          ap.capacity,
          ap.confirmed,
          ap.assigned,
        ],
        [a, 'pickup', body.requested, 'Street 1', 'requested', 'pending', null, null],
      )
      assert.equal((await q.query('select version from request where id=$1', [a])).rows[0].version, 1)
      assert.deepEqual(await (await add(a, body, owner, { key })).json(), receipt, 'replay')
      await refuse(
        await add(a, { ...body, location: 'Other' }, owner, { key }),
        409,
        'IDEMPOTENCY_CONFLICT',
      )
      assert.equal(await count(a), 1)
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where target=$1 and action='appointment_request'`,
            [receipt.id],
          )
        ).rows[0].n,
        1,
      )
      // One live appointment at a time. A cancelled one frees the request.
      await refuse(await add(a, body, owner), 409, 'APPOINTMENT_EXISTS')
      for (const state of ['confirmed', 'rescheduled'])
        await q
          .query(`update appointment set state=$2 where id=$1`, [receipt.id, state])
          .then(async () => refuse(await add(a, body, owner), 409, 'APPOINTMENT_EXISTS'))
      await q.query(`update appointment set state='completed' where id=$1`, [receipt.id])
      const second = await add(a, { ...body, method: 'onsite' }, owner)
      assert.equal(second.status, 200)
      await q.query(`update appointment set state='cancelled' where request=$1`, [a])
      const third = await add(a, body, owner)
      assert.equal(third.status, 200)

      // Customer Service: by reach.
      const b = await req(owner.id, 'review', { creator: mine.p })
      const viaAll = await add(b, body, all)
      assert.equal(viaAll.status, 200, JSON.stringify(await viaAll.clone().json()))
      const c = await req(owner.id, 'fees', { creator: mine.p })
      for (const u of [dep, other]) await refuse(await add(c, body, u), 404, 'NOT_FOUND')
      const viaOwn = await add(c, body, mine)
      assert.equal(viaOwn.status, 200, JSON.stringify(await viaOwn.clone().json()))
      const ap2 = (
        await q.query(`select 1 from audit_event where actor=$1 and action='appointment_request'`, [
          mine.p,
        ])
      ).rowCount
      assert.equal(ap2, 1)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from audit_event where action=$1 and actor=any($2)', [
        'appointment_request',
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
