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
  'request status: a customer or a capability-holding guest reads where a request stands',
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
      const ops = await account('staff', [['get_requests_id_status', 'organization']]),
        dep = await account('staff', [['get_requests_id_status', 'department']]),
        mine = await account('staff', [['get_requests_id_status', 'own']]),
        nobody = await account('staff'),
        owner = await account('customer'),
        other = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
      const get = (id, u, o = {}) =>
        fetch(`${url}/${id}/status`, {
          headers: {
            ...(o.cap ? { 'x-request-capability': o.cap } : {}),
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          },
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
      const caps = new SignedCapabilities()
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const offer = async (request, purpose, state, ageMinutes = 0) => {
        const id = randomUUID()
        await q.query(
          `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state,updated_at)
 values($1,$2,$3,$4,50000,10000,$5,$6,$7,now()-($8::int*interval '1 minute'))`,
          [id, request, 1 + Math.floor(Math.random() * 1e6), purpose, policy, ops.id, state, ageMinutes],
        )
        return id
      }
      const guestReq = (state = 'fees') => req(null, state)

      // Access and shape.
      const g = await guestReq()
      const cap = caps.issue(g).capability
      assert.equal((await get(g, null)).status, 401, 'nothing to show')
      assert.equal((await get(g, null, { cap: 'junk' })).status, 401)
      assert.equal((await get(g, null, { cap: cap.slice(0, -2) + 'xx' })).status, 401)
      assert.equal((await get(g, null, { cap: caps.issue(await guestReq()).capability })).status, 401)
      assert.equal(
        (
          await get(g, null, {
            cap: new SignedCapabilities(() => Date.now() - 3 * 3600_000).issue(g).capability,
          })
        ).status,
        401,
        'expired',
      )
      assert.equal((await get('nope', null, { cap })).status, 400)
      assert.equal((await get(g, ops)).status, 403, 'staff are neither customers nor guests')
      assert.equal((await get(g, nobody)).status, 403)

      // A guest sees the request their capability names: id, ref and state, with no offer yet.
      const r1 = await get(g, null, { cap })
      assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
      const rr = (await q.query('select ref,version from request where id=$1', [g])).rows[0]
      assert.deepEqual(await r1.json(), { id: g, ref: rr.ref, state: 'fees' })
      assert.equal(r1.headers.get('etag'), `"${rr.version}"`)
      assert.equal(r1.headers.get('cache-control'), 'no-store')
      // Offers not yet published, or settled without acceptance, are not announced.
      for (const state of ['draft', 'approved', 'rejected', 'superseded'])
        await offer(g, 'initial', state)
      assert.equal((await (await get(g, null, { cap })).json()).offer_id, undefined)
      // The published offer is announced, and so is the accepted one afterwards.
      const pub = await offer(g, 'initial', 'published', 5)
      assert.equal((await (await get(g, null, { cap })).json()).offer_id, pub)
      await q.query(`update fee_offer set state='accepted' where id=$1`, [pub])
      assert.equal((await (await get(g, null, { cap })).json()).offer_id, pub)
      // A guest hears only about the initial fee. A transport offer is for a registered customer.
      await offer(g, 'transport', 'published')
      assert.equal((await (await get(g, null, { cap })).json()).offer_id, pub)
      // Every state is reported as it is.
      for (const state of ['submitted', 'review', 'held', 'confirmed', 'declined', 'cancelled']) {
        const x = await guestReq(state)
        assert.equal((await (await get(x, null, { cap: caps.issue(x).capability })).json()).state, state)
      }
      // A request that has an owner is not a guest's: its capability no longer reads it.
      const owned = await req(owner.id, 'fees')
      await refuse(await get(owned, null, { cap: caps.issue(owned).capability }), 404, 'NOT_FOUND')
      const gone = randomUUID()
      await refuse(await get(gone, null, { cap: caps.issue(gone).capability }), 404, 'NOT_FOUND')

      // A customer sees only their own requests, with any published or accepted offer including transport.
      const own = await get(owned, owner)
      assert.equal(own.status, 200, JSON.stringify(await own.clone().json()))
      assert.deepEqual(Object.keys(await own.json()).sort(), ['id', 'ref', 'state'])
      const t = await offer(owned, 'transport', 'published', 1)
      await offer(owned, 'initial', 'accepted', 9)
      assert.equal((await (await get(owned, owner)).json()).offer_id, t, 'the newest')
      await refuse(await get(owned, other), 404, 'NOT_FOUND')
      await refuse(await get(g, owner), 404, 'NOT_FOUND')
      await refuse(await get(randomUUID(), owner), 404, 'NOT_FOUND')
      // A guest capability sent with a session: the session wins, and it is not theirs.
      await refuse(await get(g, other, { cap }), 404, 'NOT_FOUND')
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const rq = `(select id from request where vehicle=any($1))`
      await run(`delete from fee_offer where request in ${rq}`, [L.vehicles])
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
