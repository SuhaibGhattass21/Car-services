require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'payments: Finance lists and reads payments in reach, customers read their own outcome',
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
          ['get_payments', 'organization'],
          ['get_payments_id', 'organization'],
        ]),
        dep = await account('staff', [
          ['get_payments', 'department'],
          ['get_payments_id', 'department'],
        ]),
        mine = await account('staff', [
          ['get_payments', 'own'],
          ['get_payments_id', 'own'],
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
      const rA = await req(owner.id, 'fees'),
        rB = await req(owner.id, 'fees'),
        rC = await req(other.id, 'fees', { creator: mine.p })
      const proofB = await asset()
      const payment = async (request, o = {}) => {
        const id = randomUUID()
        await q.query(
          `insert into payment(id,request,job,method,amount,currency,payer,receiver,transaction_ref,proof,received,verifier,verified,rejection,state,updated_at)
 values($1,$2,$3,$4,$5,'EGP','P',$6,$7,$8,'2030-01-02T03:04:05Z',$9,$10,$11,$12,now()-($13::int*interval '1 minute'))`,
          [
            id,
            request,
            o.job ?? null,
            o.method ?? 'cash',
            o.amount ?? 5000,
            o.receiver ?? null,
            o.ref ?? null,
            o.proof ?? null,
            o.verifier ?? null,
            o.verifier ? new Date() : null,
            o.rejection ?? null,
            o.state ?? 'pending',
            o.age ?? 0,
          ],
        )
        return id
      }
      const jb = await job()
      const pA = await payment(rA, { age: 3 }),
        pB = await payment(rB, {
          age: 2,
          method: 'instapay',
          ref: 'T-' + tag,
          proof: proofB,
          receiver: ops.id,
          verifier: dep.id,
          state: 'verified',
          job: jb.id,
        }),
        pC = await payment(rC, { age: 1, state: 'rejected', rejection: 'Blurry', verifier: dep.id })

      // Access.
      assert.equal((await get('')).status, 401)
      for (const u of [owner, nobody]) {
        assert.equal((await get('', u)).status, 403)
        assert.equal((await get('/' + pA, u)).status, 403)
      }
      assert.equal((await get('/nope', all)).status, 400)
      assert.equal((await get('/' + randomUUID(), all)).status, 404)
      for (const bad of [
        '?limit=0',
        '?request=nope',
        '?job=nope',
        '?receiver=nope',
        '?proof=nope',
        '?verifier=nope',
        '?state=other',
        '?cursor=zzz',
        '?unknown=1',
      ])
        assert.equal((await get(bad, all)).status, 400, bad)

      // Shape.
      const one = await get('/' + pB, all)
      assert.equal(one.status, 200)
      assert.equal(one.headers.get('etag'), '"1"')
      assert.equal(one.headers.get('cache-control'), 'no-store')
      const rec = await one.json()
      assert.deepEqual(
        [
          rec.request,
          rec.job,
          rec.method,
          rec.amount,
          rec.currency,
          rec.payer,
          rec.receiver,
          rec.transaction_ref,
          rec.proof,
          rec.verifier,
          rec.state,
        ],
        [rB, jb.id, 'instapay', 5000, 'EGP', 'P', ops.id, 'T-' + tag, proofB, dep.id, 'verified'],
      )
      assert.equal(typeof rec.amount, 'number')
      assert.equal(rec.received, '2030-01-02T03:04:05.000000Z')
      assert.match(rec.verified, /^\d{4}-\d\d-\d\dT.*Z$/)
      const bare = await (await get('/' + pA, all)).json()
      assert.deepEqual(
        [
          bare.job,
          bare.receiver,
          bare.transaction_ref,
          bare.proof,
          bare.verifier,
          bare.verified,
          bare.rejection,
        ],
        [undefined, undefined, undefined, undefined, undefined, undefined, undefined],
        'empty fields are left out',
      )
      assert.equal((await (await get('/' + pC, all)).json()).rejection, 'Blurry')

      // Filters and paging.
      const ids = async (qs, u = all) => (await (await get(qs, u)).json()).items.map((i) => i.id)
      assert.deepEqual(await ids('?request=' + rA), [pA])
      assert.deepEqual(await ids('?job=' + jb.id), [pB])
      assert.deepEqual(await ids('?receiver=' + ops.id), [pB])
      assert.deepEqual(await ids('?proof=' + proofB), [pB])
      assert.deepEqual(await ids('?verifier=' + dep.id + '&state=rejected'), [pC])
      assert.deepEqual(await ids('?request=' + rA + '&state=verified'), [])
      assert.deepEqual(await ids('?updated_after=2999-01-01T00:00:00Z'), [])
      const p1 = await (await get(`?limit=1&verifier=${dep.id}`, all)).json()
      assert.deepEqual(
        p1.items.map((i) => i.id),
        [pB],
      )
      assert.ok(p1.next_cursor)
      const p2 = await (
        await get(`?limit=1&verifier=${dep.id}&cursor=${encodeURIComponent(p1.next_cursor)}`, all)
      ).json()
      assert.deepEqual(
        p2.items.map((i) => i.id),
        [pC],
      )
      assert.equal(p2.next_cursor, undefined)
      assert.equal(
        (await get(`?limit=1&state=pending&cursor=${encodeURIComponent(p1.next_cursor)}`, all)).status,
        400,
        'a cursor belongs to its listing',
      )

      // Reach: the request creator, then a department through a task on the request.
      assert.deepEqual(await ids('', mine), [pC])
      assert.equal((await get('/' + pC, mine)).status, 200)
      assert.equal((await get('/' + pA, mine)).status, 404)
      assert.deepEqual(await ids('', dep), [])
      const role = randomUUID()
      roles.push(role)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [role, 'tk' + tag])
      const task = randomUUID()
      L.tasks.push(task)
      await q.query(
        `insert into task(id,department,role,request,kind,target_type,target,state) values($1,$2,$3,$4,'k','t',$5,'queued')`,
        [task, dept, role, rA, randomUUID()],
      )
      assert.deepEqual(await ids('', dep), [pA])
      assert.equal((await get('/' + pB, dep)).status, 404)

      // The customer reads the outcome of their own payment, and nothing else of it.
      const st = (id, u) =>
        fetch(`${url.replace('/requests', '/payments')}/${id}/status`, {
          headers: u ? { authorization: 'Bearer ' + u.token } : {},
        })
      assert.equal((await st(pA)).status, 401)
      assert.equal((await st(pA, all)).status, 403, 'staff use the Finance read')
      assert.equal((await st('nope', owner)).status, 400)
      const s1 = await st(pA, owner)
      assert.equal(s1.status, 200)
      assert.equal(s1.headers.get('etag'), '"1"')
      assert.deepEqual(await s1.json(), {
        id: pA,
        method: 'cash',
        amount: 5000,
        state: 'pending',
        received: '2030-01-02T03:04:05.000000Z',
      })
      const s3 = await (await st(pC, other)).json()
      assert.deepEqual([s3.state, s3.rejection], ['rejected', 'Blurry'])
      await refuse(await st(pA, other), 404, 'NOT_FOUND')
      await refuse(await st(pC, owner), 404, 'NOT_FOUND')
      await refuse(await st(randomUUID(), owner), 404, 'NOT_FOUND')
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
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
    }
  },
)
