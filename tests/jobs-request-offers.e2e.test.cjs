require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'request offers: Operations drafts the next fee offer with every charge disclosed',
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
      const all = await account('staff', [['post_requests_id_offers', 'organization']]),
        dep = await account('staff', [['post_requests_id_offers', 'department']]),
        mine = await account('staff', [['post_requests_id_offers', 'own']]),
        nobody = await account('staff'),
        owner = await account('customer'),
        other = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
      const post = (id, body, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url}/${id}/offers`, {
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
      const stateOf = async (id) =>
        (await q.query('select state,version from request where id=$1', [id])).rows[0]
      const policyDraft = randomUUID()
      await q.query(
        `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',2,'{}','draft')`,
        [policyDraft, 'f' + tag],
      )
      await q.query(`update policy set state='approved' where id=$1`, [policy])
      const svcA = await newService(),
        svcB = await newService()
      const body = (o = {}) => ({
        purpose: 'initial',
        fees: [
          { description: 'Inspection', amount: 20000, service: svcA },
          { description: 'Towing', amount: 30000 },
        ],
        deposit: 10000,
        policy,
        ...o,
      })
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const a = await req(owner.id, 'fees')
      const offersOf = async (id) =>
        (
          await q.query(
            `select id,revision,purpose,fees::int fees,deposit::int deposit,state,distance_km::float8 distance_km,policy,proposed_by,version from fee_offer where request=$1 order by purpose,revision`,
            [id],
          )
        ).rows

      // Access and shape.
      assert.equal((await post(a, body(), null)).status, 401)
      assert.equal((await post(a, body(), nobody)).status, 403)
      assert.equal((await post(a, body(), owner)).status, 403)
      assert.equal((await post(a, body(), all, { nokey: true })).status, 400)
      assert.equal((await post(a, body(), all, { match: null })).status, 400)
      assert.equal((await post('nope', body(), all)).status, 400)
      for (const bad of [
        {},
        [],
        { ...body(), purpose: 'other' },
        { ...body(), purpose: undefined },
        { ...body(), fees: [] },
        { ...body(), fees: undefined },
        { ...body(), fees: [{ description: 'x', amount: -1 }] },
        { ...body(), fees: [{ description: 'x', amount: 1.5 }] },
        { ...body(), fees: [{ description: ' ', amount: 1 }] },
        { ...body(), fees: [{ description: 'x', amount: 1, extra: 1 }] },
        { ...body(), fees: [{ description: 'x', amount: 1, service: 'nope' }] },
        { ...body(), fees: Array.from({ length: 21 }, () => ({ description: 'x', amount: 1 })) },
        { ...body(), deposit: -1 },
        { ...body(), deposit: 1.5 },
        { ...body(), deposit: undefined },
        { ...body(), policy: 'nope' },
        { ...body(), policy: undefined },
        { ...body(), distance_km: -1 },
        { ...body(), distance_km: 'far' },
        { ...body(), extra: 1 },
      ])
        assert.equal((await post(a, bad, all)).status, 400, JSON.stringify(bad).slice(0, 80))
      await refuse(await post(randomUUID(), body(), all), 404, 'NOT_FOUND')
      await refuse(await post(a, body(), dep), 404, 'NOT_FOUND')
      await refuse(await post(a, body(), all, { match: 4 }), 412, 'STALE_VERSION')
      for (const state of ['submitted', 'review', 'held', 'confirmed', 'declined', 'cancelled'])
        await refuse(await post(await req(owner.id, state), body(), all), 409, 'INVALID_STATE')
      await refuse(await post(a, body({ policy: policyDraft }), all), 422, 'INVALID_POLICY')
      await refuse(await post(a, body({ policy: randomUUID() }), all), 422, 'INVALID_POLICY')
      await refuse(await post(a, body({ deposit: 50001 }), all), 422, 'INVALID_DEPOSIT')
      await refuse(
        await post(
          a,
          body({ fees: [{ description: 'x', amount: 1, service: randomUUID() }], deposit: 0 }),
          all,
        ),
        422,
        'INVALID_CHARGES',
      )
      await q.query(`update service set active=false where id=$1`, [svcB])
      await refuse(
        await post(a, body({ fees: [{ description: 'x', amount: 1, service: svcB }], deposit: 0 }), all),
        422,
        'INVALID_CHARGES',
      )
      assert.deepEqual(await offersOf(a), [], 'a refusal creates nothing')

      // The first draft is revision 1, with every charge disclosed and the fees as their sum.
      const key = randomUUID()
      const ok = await post(a, body({ distance_km: 12.5 }), all, { key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual([receipt.version, receipt.state, receipt.related], [1, 'draft', [a]])
      assert.equal(ok.headers.get('etag'), '"1"')
      const [first] = await offersOf(a)
      assert.deepEqual(
        [
          first.id,
          first.revision,
          first.purpose,
          first.fees,
          first.deposit,
          first.state,
          first.distance_km,
        ],
        [receipt.id, 1, 'initial', 50000, 10000, 'draft', 12.5],
      )
      assert.deepEqual([first.policy, first.proposed_by], [policy, all.id])
      const comps = (
        await q.query(
          `select description,amount::int amount,service from fee_component where offer=$1 order by amount`,
          [first.id],
        )
      ).rows
      assert.deepEqual(comps, [
        { description: 'Inspection', amount: 20000, service: svcA },
        { description: 'Towing', amount: 30000, service: null },
      ])
      assert.equal((await stateOf(a)).version, 1, 'the request itself is unchanged')
      assert.equal(
        (
          await q.query(`select 1 from audit_event where target=$1 and action='fee_offer_create'`, [
            first.id,
          ])
        ).rowCount,
        1,
      )
      assert.deepEqual(
        await (await post(a, body({ distance_km: 12.5 }), all, { key, match: 1 })).json(),
        receipt,
        'replay',
      )
      await refuse(await post(a, body(), all, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      assert.equal((await offersOf(a)).length, 1, 'a replay creates nothing more')

      // The next draft replaces the open one. Another purpose counts on its own.
      const second = await (await post(a, body({ deposit: 0 }), all)).json()
      assert.deepEqual(second.related, [a, first.id])
      const transport = await (await post(a, body({ purpose: 'transport' }), all)).json()
      assert.deepEqual(transport.related, [a])
      assert.deepEqual(
        (await offersOf(a)).map((o) => [o.purpose, o.revision, o.state]),
        [
          ['initial', 1, 'superseded'],
          ['initial', 2, 'draft'],
          ['transport', 1, 'draft'],
        ],
      )
      assert.equal((await offersOf(a))[0].version, 2)

      // A published or accepted offer is left alone, and the next revision follows it.
      await q.query(`update fee_offer set state='published' where id=$1`, [second.id])
      const third = await (await post(a, body(), all)).json()
      assert.deepEqual(third.related, [a])
      assert.deepEqual(
        (await offersOf(a)).filter((o) => o.purpose === 'initial').map((o) => [o.revision, o.state]),
        [
          [1, 'superseded'],
          [2, 'published'],
          [3, 'draft'],
        ],
      )

      // By reach.
      const c = await req(owner.id, 'fees', { creator: mine.p })
      await refuse(await post(c, body(), dep), 404, 'NOT_FOUND')
      assert.equal((await post(c, body(), mine)).status, 200)
      // A zero-fee offer with no distance is fine.
      const z = await req(owner.id, 'fees')
      const zero = await post(z, body({ fees: [{ description: 'Waived', amount: 0 }], deposit: 0 }), all)
      assert.equal(zero.status, 200, JSON.stringify(await zero.clone().json()))
      assert.equal((await offersOf(z))[0].distance_km, null)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const fo = `(select id from fee_offer where request in (select id from request where vehicle=any($1)))`
      await run(`delete from fee_component where offer in ${fo}`, [L.vehicles])
      await run(`delete from audit_event where target in ${fo}`, [L.vehicles])
      await run(`delete from fee_offer where id in ${fo}`, [L.vehicles])
      await run('delete from audit_event where action=$1 and actor=any($2)', ['fee_offer_create', made])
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
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
    }
  },
)
