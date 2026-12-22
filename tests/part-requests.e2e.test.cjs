require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'part requests: technicians ask, Procurement confirms availability and holds work',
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
    const unused = []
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
      const tech = await account('staff', [
          ['post_part_requests', 'assigned'],
          ['get_part_requests', 'assigned'],
          ['get_part_requests_id', 'assigned'],
          ['post_part_requests_id_cancel', 'assigned'],
        ]),
        wk = await account('staff', [
          ['post_part_requests', 'organization'],
          ['get_part_requests', 'organization'],
          ['get_part_requests_id', 'organization'],
        ]),
        proc = await account('staff', [
          ['get_part_requests', 'organization'],
          ['get_part_requests_id', 'organization'],
          ['post_part_requests_id_availability', 'organization'],
          ['post_part_requests_id_cancel', 'organization'],
        ]),
        nobody = await account('staff'),
        cust = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests',
        pbase = url.replace('/requests', '/part-requests')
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
            ...(o.match ? { 'if-match': `"${o.match}"` } : {}),
          },
          body: b === undefined ? undefined : JSON.stringify(b),
        })
      }
      const act = (id, name, b, u, match, o = {}) =>
        call('POST', `/${id}/${name}`, b, u, { match, ...o })
      const g = (r) => r.json()
      const J = await job({ coordinator: tech.id }),
        JB = await job({ coordinator: nobody.id })
      const w1 = await work(J, 'authorized'),
        w2 = await work(J, 'authorized'),
        wB = await work(JB, 'authorized'),
        wDone = await work(J, 'completed')
      const mk = (b, u = tech, o = {}) => call('POST', '', b, u, o)
      const body = (o = {}) => ({
        work: w1,
        description: 'Front brake pads',
        qty: 2,
        unit: 'set',
        specification: 'OEM 04465-0K240',
        condition: 'new',
        ...o,
      })
      const row = async (id) => (await q.query('select * from part_request where id=$1', [id])).rows[0]
      const holds = async (w) =>
        (await q.query('select * from job_hold where work=$1 order by opened', [w])).rows

      // Create
      assert.equal((await mk(body(), null)).status, 401)
      for (const bad of [
        undefined,
        [],
        {},
        { ...body(), extra: 1 },
        body({ work: 'x' }),
        body({ description: ' ' }),
        body({ qty: 0 }),
        body({ qty: 1.00001 }),
        body({ qty: '1' }),
        body({ unit: '' }),
        body({ specification: '' }),
        body({ condition: '' }),
        body({ brand: '' }),
        body({ notes: '' }),
        body({ needed: 'soon' }),
        body({ specification: undefined }),
      ])
        assert.equal((await mk(bad)).status, 400, JSON.stringify(bad))
      assert.equal((await mk(body(), tech, { nokey: true })).status, 400)
      for (const u of [nobody, cust]) assert.equal((await mk(body(), u)).status, 403)
      await refuse2(await mk(body({ work: wB })), 404, 'NOT_FOUND')
      await refuse2(await mk(body({ work: randomUUID() })), 404, 'NOT_FOUND')
      await refuse2(await mk(body({ work: wDone })), 409, 'WORK_CLOSED')
      await refuse2(
        await mk(body({ needed: new Date(Date.now() - 1000).toISOString() })),
        422,
        'INVALID_NEEDED',
      )
      assert.equal(
        (await q.query('select count(*)::int n from part_request where work=any($1)', [L.works])).rows[0]
          .n,
        0,
      )
      const needed = new Date(Date.now() + 5 * 86400000).toISOString()
      const key = randomUUID(),
        full = body({ qty: 2.5, brand: 'Toyota', notes: 'Front axle only', needed })
      const r1 = await mk(full, tech, { key })
      assert.equal(r1.headers.get('etag'), '"1"')
      const a = await g(r1)
      assert.deepEqual([a.version, a.state, a.related], [1, 'requested', [w1]])
      assert.deepEqual(await g(await mk(full, tech, { key })), a)
      await refuse2(await mk({ ...full, qty: 3 }, tech, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      const ra = await row(a.id)
      assert.deepEqual(
        [
          ra.work,
          ra.description,
          String(ra.qty),
          ra.unit,
          ra.specification,
          ra.condition,
          ra.brand,
          ra.notes,
          ra.requested_by,
          ra.state,
        ],
        [
          w1,
          'Front brake pads',
          '2.5000',
          'set',
          'OEM 04465-0K240',
          'new',
          'Toyota',
          'Front axle only',
          tech.id,
          'requested',
        ],
      )
      assert.equal(ra.needed.toISOString(), needed)
      const b = await g(await mk(body({ work: w2, description: 'Oil filter' })))
      const c = await g(await mk(body({ description: 'Hose' }), wk))
      assert.equal((await row(c.id)).requested_by, wk.id)

      // Reading
      const list = async (qs, u = wk) => g(await call('GET', qs, undefined, u))
      const ids = async (qs, u = wk) => (await list(qs, u)).items.map((x) => x.id).sort()
      assert.equal((await call('GET', '', undefined, null)).status, 401)
      for (const u of [nobody, cust]) assert.equal((await call('GET', '', undefined, u)).status, 403)
      for (const qs of ['?limit=0', '?work=x', '?requested_by=1', '?state=x', '?x=1', '?cursor=zz'])
        assert.equal((await call('GET', qs, undefined, wk)).status, 400, qs)
      assert.deepEqual(await ids('?work=' + w1), [a.id, c.id].sort())
      assert.deepEqual(await ids('?work=' + w2), [b.id])
      assert.deepEqual(await ids(`?work=${w1}&requested_by=${wk.id}`), [c.id])
      assert.deepEqual(await ids(`?work=${w1}&state=requested`), [a.id, c.id].sort())
      assert.deepEqual(await ids(`?work=${w1}&state=ordered`), [])
      assert.deepEqual(await ids('?work=' + wB, tech), [])
      const p1 = await list(`?work=${w1}&limit=1`)
      assert.ok(p1.next_cursor)
      const p2 = await list(`?work=${w1}&limit=1&cursor=${p1.next_cursor}`)
      assert.deepEqual([p2.items.length, p2.next_cursor], [1, undefined])
      assert.equal(
        (await call('GET', `?work=${w2}&cursor=${p1.next_cursor}`, undefined, wk)).status,
        400,
      )
      const one = await g(await call('GET', '/' + a.id, undefined, tech))
      assert.deepEqual(
        [
          one.id,
          one.version,
          one.work,
          one.description,
          one.qty,
          one.unit,
          one.specification,
          one.condition,
          one.brand,
          one.notes,
          one.requested_by,
          new Date(one.needed).toISOString(),
          one.state,
        ],
        [
          a.id,
          1,
          w1,
          'Front brake pads',
          2.5,
          'set',
          'OEM 04465-0K240',
          'new',
          'Toyota',
          'Front axle only',
          tech.id,
          needed,
          'requested',
        ],
      )
      assert.ok(one.created_at && one.updated_at)
      const bare = await g(await call('GET', '/' + b.id, undefined, tech))
      assert.deepEqual([bare.brand, bare.notes, bare.needed], [undefined, undefined, undefined])
      const other = await g(await mk(body({ work: wB }), wk))
      assert.equal((await call('GET', '/' + other.id, undefined, tech)).status, 404)
      assert.equal((await call('GET', '/' + other.id, undefined, wk)).status, 200)
      assert.equal((await call('GET', '/' + randomUUID(), undefined, wk)).status, 404)
      assert.equal((await call('GET', '/nope', undefined, wk)).status, 400)
      for (const u of [nobody, cust])
        assert.equal((await call('GET', '/' + a.id, undefined, u)).status, 403)

      // Availability: unavailable holds the work, available releases it
      const prov = randomUUID()
      providers.push(prov)
      await q.query(
        `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'S','supplier',false,'+201000000001','a','[]','[]',true)`,
        [prov],
      )
      const offer = async (part, o = {}) => {
        const id = randomUUID()
        await q.query(
          `insert into supplier_offer(id,part,provider,cost,available,valid_until) values($1,$2,$3,100,$4,$5)`,
          [id, part, prov, o.available ?? 5, o.until ?? null],
        )
        return id
      }
      const oOk = await offer(a.id),
        oSmall = await offer(a.id, { available: 1 }),
        oOld = await offer(a.id, { until: new Date(Date.now() - 1000).toISOString() }),
        oOther = await offer(b.id)
      for (const bad of [
        undefined,
        {},
        { state: 'x' },
        { state: 'ordered' },
        { state: 'unavailable', offer: oOk },
        { state: 'available', offer: 'x' },
        { state: 'available', extra: 1 },
      ])
        assert.equal((await act(a.id, 'availability', bad, proc, 1)).status, 400, JSON.stringify(bad))
      assert.equal((await act(a.id, 'availability', { state: 'unavailable' }, null, 1)).status, 401)
      assert.equal((await act(a.id, 'availability', { state: 'unavailable' }, proc, null)).status, 400)
      assert.equal(
        (await act(a.id, 'availability', { state: 'unavailable' }, proc, 1, { nokey: true })).status,
        400,
      )
      for (const u of [tech, nobody, cust])
        assert.equal((await act(a.id, 'availability', { state: 'unavailable' }, u, 1)).status, 403)
      await refuse2(
        await act(randomUUID(), 'availability', { state: 'unavailable' }, proc, 1),
        404,
        'NOT_FOUND',
      )
      await refuse2(
        await act(a.id, 'availability', { state: 'unavailable' }, proc, 9),
        412,
        'STALE_VERSION',
      )
      assert.equal((await holds(w1)).length, 0)
      const ku = randomUUID()
      const un = await g(await act(a.id, 'availability', { state: 'unavailable' }, proc, 1, { key: ku }))
      assert.deepEqual([un.version, un.state, un.related], [2, 'unavailable', [w1]])
      assert.deepEqual(
        await g(await act(a.id, 'availability', { state: 'unavailable' }, proc, 1, { key: ku })),
        un,
      )
      const h = await holds(w1)
      assert.equal(h.length, 1)
      assert.deepEqual(
        [h[0].job, h[0].request, h[0].department, h[0].cleared, h[0].reason.includes(a.id)],
        [J.id, J.req, dept, null, true],
      )
      // Saying it again does not stack holds.
      assert.equal((await act(a.id, 'availability', { state: 'unavailable' }, proc, 2)).status, 200)
      assert.equal((await holds(w1)).length, 1)
      for (const o of [oSmall, oOld, oOther, randomUUID()])
        await refuse2(
          await act(a.id, 'availability', { state: 'available', offer: o }, proc, 3),
          422,
          'INVALID_OFFER',
        )
      assert.equal((await holds(w1))[0].cleared, null)
      const av = await g(await act(a.id, 'availability', { state: 'available', offer: oOk }, proc, 3))
      assert.deepEqual([av.version, av.state, av.related], [4, 'available', [w1, oOk]])
      const h2 = (await holds(w1))[0]
      assert.ok(h2.cleared)
      assert.equal(h2.cleared_by, proc.id)
      // The part is confirmed again, then goes missing: a new hold opens.
      assert.equal((await act(a.id, 'availability', { state: 'unavailable' }, proc, 4)).status, 200)
      assert.equal((await holds(w1)).filter((x) => !x.cleared).length, 1)
      await q.query(`update part_request set state='ordered' where id=$1`, [b.id])
      await refuse2(
        await act(b.id, 'availability', { state: 'available' }, proc, 1),
        409,
        'PART_NOT_ACTIONABLE',
      )

      // Cancel stops uncommitted sourcing and frees the work
      for (const bad of [undefined, {}, { reason: '' }, { reason: 'x', extra: 1 }])
        assert.equal((await act(c.id, 'cancel', bad, tech, 1)).status, 400, JSON.stringify(bad))
      for (const u of [nobody, cust])
        assert.equal((await act(c.id, 'cancel', { reason: 'x' }, u, 1)).status, 403)
      await refuse2(await act(other.id, 'cancel', { reason: 'x' }, tech, 1), 404, 'NOT_FOUND')
      await refuse2(await act(c.id, 'cancel', { reason: 'x' }, tech, 7), 412, 'STALE_VERSION')
      const cx = await g(await act(c.id, 'cancel', { reason: 'Found in stock' }, tech, 1))
      assert.deepEqual([cx.version, cx.state], [2, 'cancelled'])
      await refuse2(await act(c.id, 'cancel', { reason: 'again' }, tech, 2), 409, 'PART_NOT_ACTIONABLE')
      await refuse2(await act(b.id, 'cancel', { reason: 'late' }, proc, 1), 409, 'PART_NOT_ACTIONABLE')
      const ver = (await row(a.id)).version
      const cu = await g(await act(a.id, 'cancel', { reason: 'No longer needed' }, proc, ver))
      assert.equal(cu.state, 'cancelled')
      assert.equal((await holds(w1)).filter((x) => !x.cleared).length, 0)
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where action='part_request_cancel' and target=$1`,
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
        'delete from audit_event where target in (select id from part_request where work=any($1))',
        [L.works],
      )
      await run0('delete from job_hold where work=any($1)', [L.works])
      await run0(
        'delete from supplier_offer where part in (select id from part_request where work=any($1))',
        [L.works],
      )
      await run0('delete from part_request where work=any($1)', [L.works])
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
