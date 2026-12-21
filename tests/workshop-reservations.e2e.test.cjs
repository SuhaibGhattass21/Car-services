require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'reservations: book, read, cancel and release workshop resources',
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
      const rl = (scope, extra = []) => [
          ['get_reservations', scope],
          ['get_reservations_id', scope],
          ...extra.map((o) => [o, scope]),
        ],
        ops3 = ['post_reservations', 'post_reservations_id_cancel', 'post_reservations_id_release'],
        tech = await account('staff', rl('assigned', ops3)),
        sup = await account('staff', rl('organization', ops3)),
        reader = await account('staff', rl('organization')),
        nobody = await account('staff'),
        owner = await account('customer')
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
      const base = url.replace('/requests', '/reservations')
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
      const when = (mins) => new Date(Date.now() - mins * 60000).toISOString()
      const wshop = async (o = {}) => {
        const id = randomUUID()
        providers.push(id)
        await q.query(
          `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,$2,'workshop',$3,'+201000000005','addr','{"people":[]}','[]',$4)`,
          [id, 'pv' + tag, o.internal ?? true, o.active ?? true],
        )
        return id
      }
      const newRes = async (workshop, available = true) => {
        const id = randomUUID()
        resources.push(id)
        await q.query(
          `insert into resource(id,workshop,kind,label,specialty,available) values($1,$2,'bay','Bay','general',$3)`,
          [id, workshop, available],
        )
        return id
      }
      const ws = await wshop()
      const R1 = await newRes(ws),
        R2 = await newRes(ws),
        Roff = await newRes(ws, false),
        Rext = await newRes(await wshop({ internal: false })),
        Rdead = await newRes(await wshop({ active: false }))
      const jA = await job({ coordinator: tech.id }),
        jB = await job({ coordinator: sup.id })
      const wA = await work(jA, 'pending'),
        wA2 = await work(jA, 'authorized'),
        wCancelled = await work(jA, 'cancelled'),
        wDone = await work(jA, 'completed'),
        wB = await work(jB, 'pending')
      const g = (r) => r.json()
      const at = (mins) => new Date(Date.now() + mins * 60000).toISOString()
      const fresh = (o = {}) => ({
        work: wA,
        resource: R1,
        starts: at(60),
        ends: at(120),
        priority: 3,
        ...o,
      })
      const rsv = async (id) => (await q.query('select * from reservation where id=$1', [id])).rows[0]
      const add = (b, u = tech, o = {}) => send('', b, u, o)
      const mk = async (b, u = tech) => {
        const r = await add(b, u)
        assert.equal(r.status, 200, JSON.stringify(b) + JSON.stringify(await r.clone().json()))
        return (await g(r)).id
      }
      const ver = async (id) => (await rsv(id)).version
      const end = (how, id, reason, u = tech, o = {}) =>
        send(`/${id}/${how}`, reason === undefined ? {} : { reason }, u, {
          match: o.match ?? undefined,
          ...o,
        })
      assert.equal((await add(fresh(), null)).status, 401)
      for (const bad of [
        [],
        {},
        { ...fresh(), extra: 1 },
        fresh({ work: 'x' }),
        fresh({ resource: undefined }),
        fresh({ starts: 'soon' }),
        fresh({ ends: undefined }),
        fresh({ ends: at(60) }),
        fresh({ ends: at(30) }),
        fresh({ priority: -1 }),
        fresh({ priority: 1.5 }),
        fresh({ priority: '1' }),
        fresh({ priority: 1001 }),
        fresh({ priority: undefined }),
      ])
        assert.equal((await add(bad)).status, 400, JSON.stringify(bad))
      assert.equal((await add(null)).status, 400)
      assert.equal((await add(fresh(), tech, { nokey: true })).status, 400)
      for (const u of [nobody, owner, reader]) assert.equal((await add(fresh(), u)).status, 403)
      await refuse2(await add(fresh({ work: wB })), 404, 'NOT_FOUND')
      await refuse2(await add(fresh({ work: randomUUID() })), 404, 'NOT_FOUND')
      await refuse2(await add(fresh({ work: wCancelled })), 409, 'WORK_CLOSED')
      await refuse2(await add(fresh({ work: wDone })), 409, 'WORK_CLOSED')
      for (const r of [Roff, Rext, Rdead, randomUUID()])
        await refuse2(await add(fresh({ resource: r })), 422, 'INVALID_RESOURCE')
      await refuse2(await add(fresh({ starts: at(-120), ends: at(-60) })), 422, 'INVALID_WINDOW')
      assert.equal(
        (await q.query('select count(*)::int n from reservation where resource=any($1)', [resources]))
          .rows[0].n,
        0,
      )
      // Booking.
      const key = randomUUID(),
        full = fresh()
      const r1 = await add(full, tech, { key })
      assert.equal(r1.status, 200)
      assert.equal(r1.headers.get('etag'), '"1"')
      const rec = await g(r1)
      assert.deepEqual([rec.version, rec.state, rec.related], [1, 'booked', [wA, R1]])
      assert.deepEqual(await g(await add(full, tech, { key })), rec)
      await refuse2(await add({ ...full, priority: 4 }, tech, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      const st = await rsv(rec.id)
      assert.deepEqual([st.work, st.resource, st.priority, st.state], [wA, R1, 3, 'booked'])
      assert.equal(st.starts.toISOString(), full.starts)
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where action='reservation_create' and target=$1`,
            [rec.id],
          )
        ).rows[0].n,
        1,
      )
      // Exclusive: overlap on the same resource is refused, neighbours and other resources are not.
      for (const [s, e] of [
        [60, 120],
        [90, 100],
        [30, 61],
        [119, 200],
        [0, 500],
      ])
        await refuse2(await add(fresh({ work: wA2, starts: at(s), ends: at(e) })), 409, 'RESOURCE_BUSY')
      const before = await mk(fresh({ work: wA2, starts: at(0), ends: at(59), priority: 0 }))
      const after = await mk(fresh({ work: wA2, starts: at(120), ends: at(180), priority: 1000 }))
      const other = await mk(fresh({ work: wA2, resource: R2 }))
      // Two bookings racing for one free window: exactly one wins.
      const race = await Promise.all(
        [tech, sup].map((u) => add(fresh({ work: wA2, starts: at(300), ends: at(360) }), u)),
      )
      assert.deepEqual(race.map((r) => r.status).sort(), [200, 409])
      const lost = race.find((r) => r.status === 409)
      assert.equal((await g(lost)).code, 'RESOURCE_BUSY')
      // Reading.
      const one = await get(`/${rec.id}`, tech)
      assert.equal(one.status, 200)
      assert.equal(one.headers.get('etag'), '"1"')
      const ob = await g(one)
      assert.deepEqual(Object.keys(ob).sort(), [
        'created_at',
        'ends',
        'id',
        'priority',
        'resource',
        'starts',
        'state',
        'updated_at',
        'version',
        'work',
      ])
      assert.deepEqual(
        [ob.work, ob.resource, ob.priority, ob.state, Date.parse(ob.starts)],
        [wA, R1, 3, 'booked', Date.parse(full.starts)],
      )
      assert.equal((await g(await get(`/${rec.id}`, sup))).id, rec.id)
      assert.equal((await g(await get(`/${rec.id}`, reader))).id, rec.id)
      assert.equal((await get(`/${rec.id}`)).status, 401)
      assert.equal((await get('/nope', tech)).status, 400)
      for (const u of [nobody, owner]) assert.equal((await get(`/${rec.id}`, u)).status, 403)
      const supRes = await mk(fresh({ work: wB, resource: R2, starts: at(600), ends: at(660) }), sup)
      await refuse2(await get(`/${supRes}`, tech), 404, 'NOT_FOUND')
      await refuse2(await get(`/${randomUUID()}`, sup), 404, 'NOT_FOUND')
      // Listing.
      const ids = async (qs, u = sup) => (await g(await get(qs, u))).items.map((i) => i.id)
      assert.deepEqual((await ids(`?work=${wA}`, tech)).sort(), [rec.id])
      assert.deepEqual(await ids(`?work=${wB}&resource=${R2}`), [supRes])
      assert.deepEqual(await ids(`?work=${wB}`, tech), [])
      assert.deepEqual((await ids(`?resource=${R2}&state=booked`)).sort(), [other, supRes].sort())
      assert.deepEqual(await ids(`?resource=${R2}&state=released`), [])
      assert.equal((await ids(`?work=${wA2}`)).length, 4)
      const walk = async (extra, limit) => {
        const out = []
        let cursor = ''
        for (let n = 0; n < 20; n++) {
          const page = await g(await get(`?limit=${limit}${extra}${cursor}`, sup))
          out.push(...page.items.map((i) => i.id))
          if (!page.next_cursor) break
          cursor = `&cursor=${encodeURIComponent(page.next_cursor)}`
        }
        return out
      }
      const paged = await walk(`&work=${wA2}`, 1)
      assert.deepEqual([...paged].sort(), (await ids(`?work=${wA2}`)).sort())
      assert.equal(new Set(paged).size, 4)
      const first = await g(await get(`?limit=1&work=${wA2}`, sup))
      assert.equal(
        (await get(`?limit=1&work=${wA}&cursor=${encodeURIComponent(first.next_cursor)}`, sup)).status,
        400,
      )
      for (const qs of [
        '?work=x',
        '?resource=x',
        '?state=open',
        '?foo=1',
        '?limit=0',
        '?updated_after=x',
        '?cursor=zz',
      ])
        assert.equal((await get(qs, sup)).status, 400, qs)
      assert.equal((await get('')).status, 401)
      for (const u of [nobody, owner]) assert.equal((await get('', u)).status, 403)
      // Cancelling an unused booking.
      const v1 = await ver(rec.id)
      assert.equal((await end('cancel', rec.id, 'x', tech, { nokey: true, match: v1 })).status, 400)
      assert.equal((await end('cancel', rec.id, 'x', tech)).status, 400)
      for (const b of [{}, { reason: ' ' }, { reason: 'x', more: 1 }, { reason: 5 }, null])
        assert.equal((await send(`/${rec.id}/cancel`, b, tech, { match: v1 })).status, 400)
      assert.equal((await end('cancel', 'nope', 'x', tech, { match: v1 })).status, 400)
      assert.equal((await end('cancel', rec.id, 'x', null, { match: v1 })).status, 401)
      for (const u of [nobody, owner, reader])
        assert.equal((await end('cancel', rec.id, 'x', u, { match: v1 })).status, 403)
      await refuse2(await end('cancel', supRes, 'x', tech, { match: 1 }), 404, 'NOT_FOUND')
      await refuse2(await end('cancel', rec.id, 'x', tech, { match: v1 + 5 }), 412, 'STALE_VERSION')
      await refuse2(await end('release', rec.id, 'x', tech, { match: v1 }), 409, 'NOT_STARTED')
      const ck = randomUUID()
      const c1 = await end('cancel', rec.id, 'Plan changed', tech, { key: ck, match: v1 })
      assert.equal(c1.status, 200)
      assert.equal(c1.headers.get('etag'), '"2"')
      const crec = await g(c1)
      assert.deepEqual([crec.id, crec.version, crec.state], [rec.id, 2, 'cancelled'])
      assert.deepEqual(
        await g(await end('cancel', rec.id, 'Plan changed', tech, { key: ck, match: v1 })),
        crec,
      )
      const s2 = await rsv(rec.id)
      assert.deepEqual([s2.state, s2.version], ['cancelled', 2])
      const aud = (
        await q.query(`select reason from audit_event where action='reservation_cancel' and target=$1`, [
          rec.id,
        ])
      ).rows
      assert.deepEqual(aud, [{ reason: 'Plan changed' }])
      await refuse2(await end('cancel', rec.id, 'again', tech, { match: 2 }), 409, 'NOT_BOOKED')
      await refuse2(await end('release', rec.id, 'again', tech, { match: 2 }), 409, 'NOT_BOOKED')
      // The freed window can be booked again.
      const again = await mk(fresh({ work: wA2, starts: at(61), ends: at(118) }))
      assert.equal((await rsv(again)).state, 'booked')
      // Releasing occupancy that began.
      const live = await mk(fresh({ work: wA, resource: R2, starts: at(-30), ends: at(30) }))
      await refuse2(await end('cancel', live, 'x', tech, { match: 1 }), 409, 'ALREADY_STARTED')
      await refuse2(await end('release', live, 'x', tech, { match: 9 }), 412, 'STALE_VERSION')
      for (const u of [nobody, owner, reader])
        assert.equal((await end('release', live, 'x', u, { match: 1 })).status, 403)
      const rk = randomUUID()
      const rel = await end('release', live, 'Work finished early', tech, { key: rk, match: 1 })
      assert.equal(rel.status, 200)
      const rrec = await g(rel)
      assert.deepEqual([rrec.version, rrec.state, rrec.related], [2, 'released', [wA, R2]])
      assert.deepEqual(
        await g(await end('release', live, 'Work finished early', tech, { key: rk, match: 1 })),
        rrec,
      )
      assert.equal((await rsv(live)).state, 'released')
      await refuse2(await end('release', live, 'x', tech, { match: 2 }), 409, 'NOT_BOOKED')
      // A released period no longer blocks the resource.
      await mk(fresh({ work: wA, resource: R2, starts: at(-10), ends: at(20) }))
      // The organization can end any booking.
      const sc = await end('cancel', supRes, 'Moved', sup, { match: 1 })
      assert.equal(sc.status, 200)
      assert.equal((await g(await get(`/${supRes}`, sup))).state, 'cancelled')
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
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
