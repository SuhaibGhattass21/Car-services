require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'supplier offers: Procurement records nonbinding offers for a part',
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
      resources = [],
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
    const parts = []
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
      const proc = await account('staff', [
          ['post_supplier_offers', 'organization'],
          ['get_supplier_offers', 'organization'],
          ['get_supplier_offers_id', 'organization'],
        ]),
        lim = await account('staff', [
          ['post_supplier_offers', 'assigned'],
          ['get_supplier_offers', 'assigned'],
          ['get_supplier_offers_id', 'assigned'],
        ]),
        nobody = await account('staff'),
        cust = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests',
        pbase = url.replace('/requests', '/supplier-offers')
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
      const send = (path, b, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(base + path, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
            ...(o.match ? { 'if-match': `"${o.match}"` } : {}),
          },
          body: JSON.stringify(b),
        })
      }
      const get = (path, u) =>
        fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
      const refuse2 = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const call = (method, path, b, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(pbase + path, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(method === 'POST' && !o.nokey ? { 'idempotency-key': key } : {}),
          },
          body: b === undefined ? undefined : JSON.stringify(b),
        })
      }
      const g = (r) => r.json()
      const supplier = async (o = {}) => {
        const id = randomUUID()
        providers.push(id)
        await q.query(
          `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'S',$2,false,'+201000000001','a','[]','[]',$3)`,
          [id, o.kind ?? 'supplier', o.active ?? true],
        )
        return id
      }
      const sA = await supplier(),
        sB = await supplier(),
        sWs = await supplier({ kind: 'workshop' }),
        sOff = await supplier({ active: false })
      const J = await job({ coordinator: lim.id }),
        JB = await job({ coordinator: nobody.id })
      const w1 = await work(J, 'authorized'),
        wB = await work(JB, 'authorized')
      const part = async (w, state = 'requested') => {
        const id = randomUUID()
        parts.push(id)
        await q.query(
          `insert into part_request(id,work,description,qty,unit,specification,condition,requested_by,state) values($1,$2,'Pads',2,'set','spec','new',$3,$4)`,
          [id, w, lim.id, state],
        )
        return id
      }
      const p1 = await part(w1),
        p2 = await part(w1, 'unavailable'),
        pB = await part(wB),
        pOrd = await part(w1, 'ordered'),
        pCx = await part(w1, 'cancelled')
      const mk = (b, u = proc, o = {}) => call('POST', '', b, u, o)
      const body = (o = {}) => ({ part: p1, provider: sA, cost: 1500, available: 4, ...o })
      const row = async (id) => (await q.query('select * from supplier_offer where id=$1', [id])).rows[0]
      const partState = async (id) =>
        (await q.query('select state,version from part_request where id=$1', [id])).rows[0]

      assert.equal((await mk(body(), null)).status, 401)
      for (const bad of [
        undefined,
        [],
        {},
        { ...body(), extra: 1 },
        body({ part: 'x' }),
        body({ provider: 'x' }),
        body({ cost: -1 }),
        body({ cost: 1.5 }),
        body({ cost: '1' }),
        body({ available: -1 }),
        body({ available: 1.00001 }),
        body({ available: '1' }),
        body({ valid_until: 'soon' }),
        body({ terms: '' }),
        body({ cost: undefined }),
        body({ available: undefined }),
      ])
        assert.equal((await mk(bad)).status, 400, JSON.stringify(bad))
      assert.equal((await mk(body(), proc, { nokey: true })).status, 400)
      for (const u of [nobody, cust]) assert.equal((await mk(body(), u)).status, 403)
      await refuse2(await mk(body({ part: pB }), lim), 404, 'NOT_FOUND')
      await refuse2(await mk(body({ part: randomUUID() })), 404, 'NOT_FOUND')
      for (const p of [pOrd, pCx]) await refuse2(await mk(body({ part: p })), 409, 'PART_NOT_ACTIONABLE')
      for (const pr of [sWs, sOff, randomUUID()])
        await refuse2(await mk(body({ provider: pr })), 422, 'INVALID_PROVIDER')
      await refuse2(
        await mk(body({ valid_until: new Date(Date.now() - 1000).toISOString() })),
        422,
        'INVALID_VALIDITY',
      )
      assert.equal(
        (await q.query('select count(*)::int n from supplier_offer where part=any($1)', [parts])).rows[0]
          .n,
        0,
      )
      assert.deepEqual(await partState(p1), { state: 'requested', version: 1 })

      const until = new Date(Date.now() + 3 * 86400000).toISOString()
      const key = randomUUID(),
        full = body({ valid_until: until, terms: 'Ex works, 3 days', available: 2.5 })
      const r1 = await mk(full, proc, { key })
      assert.equal(r1.headers.get('etag'), '"1"')
      const a = await g(r1)
      assert.deepEqual([a.version, a.state, a.related], [1, 'offered', [p1, sA]])
      assert.deepEqual(await g(await mk(full, proc, { key })), a)
      await refuse2(await mk({ ...full, cost: 1 }, proc, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      const ra = await row(a.id)
      assert.deepEqual(
        [ra.part, ra.provider, String(ra.cost), String(ra.available), ra.terms],
        [p1, sA, '1500', '2.5000', 'Ex works, 3 days'],
      )
      assert.equal(ra.valid_until.toISOString(), until)
      // The first offer starts sourcing; later ones leave the state alone.
      assert.deepEqual(await partState(p1), { state: 'sourcing', version: 2 })
      const b = await g(await mk(body({ provider: sB, available: 0 }), lim))
      assert.equal(String((await row(b.id)).available), '0.0000')
      assert.deepEqual(await partState(p1), { state: 'sourcing', version: 2 })
      const c = await g(await mk(body({ part: p2, cost: 0 })))
      assert.deepEqual(await partState(p2), { state: 'unavailable', version: 1 })

      const list = async (qs, u = proc) => g(await call('GET', qs, undefined, u))
      const ids = async (qs, u = proc) => (await list(qs, u)).items.map((x) => x.id).sort()
      assert.equal((await call('GET', '', undefined, null)).status, 401)
      for (const u of [nobody, cust]) assert.equal((await call('GET', '', undefined, u)).status, 403)
      for (const qs of ['?limit=0', '?part=x', '?provider=1', '?x=1', '?cursor=zz'])
        assert.equal((await call('GET', qs, undefined, proc)).status, 400, qs)
      assert.deepEqual(await ids('?part=' + p1), [a.id, b.id].sort())
      assert.deepEqual(await ids('?provider=' + sA), [a.id, c.id].sort())
      assert.deepEqual(await ids(`?part=${p1}&provider=${sB}`), [b.id])
      assert.deepEqual(await ids('?part=' + p1, lim), [a.id, b.id].sort())
      assert.deepEqual(await ids('?part=' + pB, lim), [])
      const pg1 = await list(`?part=${p1}&limit=1`)
      assert.ok(pg1.next_cursor)
      const pg2 = await list(`?part=${p1}&limit=1&cursor=${pg1.next_cursor}`)
      assert.deepEqual([pg2.items.length, pg2.next_cursor], [1, undefined])
      assert.equal(
        (await call('GET', `?part=${p2}&cursor=${pg1.next_cursor}`, undefined, proc)).status,
        400,
      )
      const one = await g(await call('GET', '/' + a.id, undefined, proc))
      assert.deepEqual(
        [
          one.id,
          one.version,
          one.part,
          one.provider,
          one.cost,
          one.available,
          new Date(one.valid_until).toISOString(),
          one.terms,
        ],
        [a.id, 1, p1, sA, 1500, 2.5, until, 'Ex works, 3 days'],
      )
      assert.ok(one.created_at && one.updated_at)
      const bare = await g(await call('GET', '/' + b.id, undefined, lim))
      assert.deepEqual([bare.valid_until, bare.terms, bare.available], [undefined, undefined, 0])
      // An offer for a part outside the caller's reach looks the same as a missing one.
      const oB = randomUUID()
      await q.query(
        `insert into supplier_offer(id,part,provider,cost,available) values($1,$2,$3,10,1)`,
        [oB, pB, sA],
      )
      assert.equal((await call('GET', '/' + oB, undefined, lim)).status, 404)
      assert.equal((await call('GET', '/' + oB, undefined, proc)).status, 200)
      assert.equal((await call('GET', '/' + randomUUID(), undefined, proc)).status, 404)
      assert.equal((await call('GET', '/nope', undefined, proc)).status, 400)
      for (const u of [nobody, cust])
        assert.equal((await call('GET', '/' + a.id, undefined, u)).status, 403)
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where action='supplier_offer_create' and target=$1`,
            [a.id],
          )
        ).rows[0].n,
        1,
      )
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const run0 = (sql, p) => q.query(sql, p).catch(() => {})
      await run0(
        'delete from audit_event where target in (select id from supplier_offer where part=any($1))',
        [parts],
      )
      await run0('delete from supplier_offer where part=any($1)', [parts])
      await run0('delete from part_request where id=any($1)', [parts])
      const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
      await run(
        `delete from audit_event where target in (select id from dispatch where job in ${jobs})`,
        [L.vehicles],
      )
      await run('delete from reservation where resource=any($1)', [resources])
      await run('delete from resource where id=any($1)', [resources])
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
      await run('delete from qc_report where id=any($1)', [L.qcs])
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
