require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'deliveries: plan the hand-back of a vehicle and record how it went',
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
    const legs = [],
      handovers = []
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
      const ops = await account('staff', [
          ['get_deliveries', 'organization'],
          ['get_deliveries_id', 'organization'],
          ['post_deliveries', 'organization'],
          ['post_deliveries_id_outcome', 'organization'],
        ]),
        reader = await account('staff', [
          ['get_deliveries', 'organization'],
          ['get_deliveries_id', 'organization'],
        ]),
        lim = await account('staff', [
          ['get_deliveries', 'assigned'],
          ['get_deliveries_id', 'assigned'],
          ['post_deliveries', 'assigned'],
          ['post_deliveries_id_outcome', 'assigned'],
        ]),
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
      const base = url.replace('/requests', '/deliveries')
      const call = (method, path, b, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(base + path, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(method === 'POST' && !o.nokey ? { 'idempotency-key': key } : {}),
            ...(o.match !== undefined ? { 'if-match': `"${o.match}"` } : {}),
          },
          body: b === undefined ? undefined : JSON.stringify(b),
        })
      }
      const refuse2 = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const g = (r) => r.json()
      const at = (mins) => new Date(Date.now() + mins * 60000).toISOString()
      const home = async (state = 'held', o = {}) => {
        const j = await job({ coordinator: lim.id, vehicle: await newVehicle(), custody: state, ...o })
        return { j, c: (await q.query('select custody from job where id=$1', [j.id])).rows[0].custody }
      }
      const legOf = async (h, kind = 'delivery', state = 'planned') => {
        const id = randomUUID()
        legs.push(id)
        await q.query(
          `insert into leg(id,job,custody,kind,mode,origin,destination,planned,state) values($1,$2,$3,$4,'drive','o','d',now(),$5)`,
          [id, h.j.id, h.c, kind, state],
        )
        return id
      }
      const handoverOf = async (h, kind = 'return', state = 'verified') => {
        const id = randomUUID()
        handovers.push(id)
        await q.query(
          `insert into handover(id,custody,job,kind,from_party,to_party,location,captured,state) values($1,$2,$3,$4,'Garage','Owner','Smouha',now(),$5)`,
          [id, h.c, h.j.id, kind, state],
        )
        return id
      }
      const mk = (b, u = ops, o = {}) => call('POST', '', b, u, o)
      const body = (h, o = {}) => ({
        custody: h.c,
        job: h.j.id,
        method: 'home',
        location: 'Nasr City',
        recipient: 'Owner',
        planned: at(60),
        ...o,
      })
      const out = (id, b, match, u = ops, o = {}) =>
        call('POST', `/${id}/outcome`, b, u, { match, ...o })
      const rowOf = async (id) => (await q.query('select * from delivery where id=$1', [id])).rows[0]

      const A = await home(),
        B = await home(),
        Other = await home('held', { coordinator: nobody.id }),
        Pend = await home('pending'),
        Closed = await home('held', { state: 'closed' })
      const legA = await legOf(A)

      // Validation and access
      assert.equal((await mk(body(A), null)).status, 401)
      for (const bad of [
        undefined,
        [],
        {},
        { ...body(A), extra: 1 },
        body(A, { custody: 'x' }),
        body(A, { job: 'x' }),
        body(A, { method: 'post' }),
        body(A, { location: '' }),
        body(A, { recipient: undefined }),
        body(A, { planned: 'soon' }),
        body(A, { leg: 'x' }),
      ])
        assert.equal((await mk(bad)).status, 400, JSON.stringify(bad))
      assert.equal((await mk(body(A), ops, { nokey: true })).status, 400)
      for (const u of [nobody, cust, reader]) assert.equal((await mk(body(A), u)).status, 403)
      await refuse2(await mk(body(Other), lim), 404, 'NOT_FOUND')
      await refuse2(await mk(body(A, { job: randomUUID() })), 404, 'NOT_FOUND')

      // Refusals leave nothing behind
      await refuse2(await mk(body(A, { custody: B.c })), 422, 'CUSTODY_MISMATCH')
      await refuse2(await mk(body(Pend)), 409, 'CUSTODY_NOT_HELD')
      await refuse2(await mk(body(Closed)), 409, 'JOB_NOT_OPEN')
      await refuse2(await mk(body(A, { planned: at(-5) })), 422, 'INVALID_TIME')
      for (const leg of [
        randomUUID(),
        await legOf(B),
        await legOf(A, 'transfer'),
        await legOf(A, 'delivery', 'cancelled'),
        await legOf(A, 'delivery', 'completed'),
      ])
        await refuse2(await mk(body(A, { leg })), 422, 'INVALID_LEG')
      assert.equal(
        (await q.query('select count(*)::int n from delivery where job=any($1)', [L.jobs])).rows[0].n,
        0,
      )

      // Planning
      const key = randomUUID(),
        planned = at(60),
        b1 = body(A, { planned, leg: legA })
      const r1 = await mk(b1, ops, { key })
      assert.equal(r1.headers.get('etag'), '"1"')
      const a = await g(r1)
      assert.deepEqual([a.version, a.state, a.related], [1, 'planned', [A.c, A.j.id]])
      assert.deepEqual(await g(await mk(b1, ops, { key })), a)
      await refuse2(
        await mk({ ...b1, location: 'elsewhere' }, ops, { key }),
        409,
        'IDEMPOTENCY_CONFLICT',
      )
      const ra = await rowOf(a.id)
      assert.deepEqual(
        [ra.custody, ra.job, ra.method, ra.location, ra.recipient, ra.leg, ra.return_event, ra.state],
        [A.c, A.j.id, 'home', 'Nasr City', 'Owner', legA, null, 'planned'],
      )
      assert.equal(ra.planned.toISOString(), planned)
      await refuse2(await mk(body(A)), 409, 'DELIVERY_OPEN')
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where action='delivery_create' and target=$1`,
            [a.id],
          )
        ).rows[0].n,
        1,
      )
      // Collection by the owner needs no leg, and a lim reviewer reaches its own job.
      const c1 = await g(await mk(body(B, { method: 'collection' }), lim))
      assert.equal(c1.state, 'planned')

      // Outcomes: validation and access
      for (const bad of [
        undefined,
        {},
        { event: 'cancel' },
        { event: 'reschedule' },
        { event: 'reschedule', planned: 'x' },
        { event: 'reschedule', planned: at(5), handover: randomUUID() },
        { event: 'fail' },
        { event: 'fail', reason: '' },
        { event: 'fail', reason: 'no show', planned: at(5) },
        { event: 'complete' },
        { event: 'complete', handover: 'x' },
        { event: 'complete', handover: randomUUID(), reason: 'x' },
      ])
        assert.equal((await out(a.id, bad, 1)).status, 400, JSON.stringify(bad))
      const rs = { event: 'reschedule', planned: at(120) }
      assert.equal((await out(a.id, rs, undefined)).status, 400)
      assert.equal((await out(a.id, rs, 1, ops, { nokey: true })).status, 400)
      assert.equal((await out('nope', rs, 1)).status, 400)
      assert.equal((await out(a.id, rs, 1, null)).status, 401)
      for (const u of [nobody, cust, reader]) assert.equal((await out(a.id, rs, 1, u)).status, 403)
      await refuse2(await out(randomUUID(), rs, 1), 404, 'NOT_FOUND')
      const dOther = await g(await mk(body(Other), ops))
      await refuse2(await out(dOther.id, rs, 1, lim), 404, 'NOT_FOUND')
      await refuse2(await out(a.id, rs, 7), 412, 'STALE_VERSION')
      await refuse2(await out(a.id, { event: 'reschedule', planned: at(-5) }, 1), 422, 'INVALID_TIME')
      assert.equal((await rowOf(a.id)).version, 1)

      // Reschedule keeps the delivery open
      const later = at(180),
        rk = randomUUID()
      const s1 = await out(
        a.id,
        { event: 'reschedule', planned: later, reason: 'Customer asked' },
        1,
        ops,
        { key: rk },
      )
      assert.equal(s1.headers.get('etag'), '"2"')
      const s = await g(s1)
      assert.deepEqual([s.version, s.state], [2, 'rescheduled'])
      assert.deepEqual(
        await g(
          await out(a.id, { event: 'reschedule', planned: later, reason: 'Customer asked' }, 1, ops, {
            key: rk,
          }),
        ),
        s,
      )
      const rb = await rowOf(a.id)
      assert.deepEqual(
        [rb.state, rb.reason, rb.planned.toISOString()],
        ['rescheduled', 'Customer asked', later],
      )
      await refuse2(await mk(body(A)), 409, 'DELIVERY_OPEN')

      // Completion needs a verified return of this custody and job, once the vehicle is home
      const done = { event: 'complete' }
      const hv = await handoverOf(A)
      const early = await out(a.id, { ...done, handover: hv }, 2)
      await refuse2(early, 422, 'INVALID_HANDOVER') // custody still held
      await q.query(`update custody set state='returned',returned=now() where id=$1`, [A.c])
      for (const h of [
        randomUUID(),
        await handoverOf(A, 'return', 'pending'),
        await handoverOf(A, 'pickup', 'verified'),
        await handoverOf(B),
      ])
        await refuse2(await out(a.id, { ...done, handover: h }, 2), 422, 'INVALID_HANDOVER')
      const cdone = await g(await out(a.id, { ...done, handover: hv }, 2))
      assert.deepEqual([cdone.version, cdone.state], [3, 'completed'])
      const rc = await rowOf(a.id)
      assert.deepEqual([rc.state, rc.return_event], ['completed', hv])
      // A finished delivery takes no more events.
      for (const e of [rs, { event: 'fail', reason: 'x' }, { ...done, handover: hv }])
        await refuse2(await out(a.id, e, 3), 409, 'DELIVERY_CLOSED')

      // A failed delivery leaves the vehicle in custody and frees the custody for a new plan
      const f1 = await out(c1.id, { event: 'fail', reason: 'Nobody home' }, 1, lim)
      const f = await g(f1)
      assert.deepEqual([f.version, f.state], [2, 'failed'])
      const rf = await rowOf(c1.id)
      assert.deepEqual([rf.state, rf.reason], ['failed', 'Nobody home'])
      assert.equal((await q.query('select state from custody where id=$1', [B.c])).rows[0].state, 'held')
      await refuse2(await out(c1.id, rs, 2), 409, 'DELIVERY_CLOSED')
      const c2 = await g(await mk(body(B, { planned: at(300) })))
      assert.equal(c2.state, 'planned')
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where target=any($1) and action like 'delivery_%'`,
            [[a.id, c1.id]],
          )
        ).rows[0].n,
        5,
      )

      // Reading
      const list = async (qs = '', u = ops) => g(await call('GET', qs, undefined, u))
      const ids = async (qs, u = ops) => (await list(qs, u)).items.map((x) => x.id).sort()
      assert.equal((await call('GET', '', undefined, null)).status, 401)
      for (const u of [nobody, cust]) assert.equal((await call('GET', '', undefined, u)).status, 403)
      for (const qs of ['?limit=0', '?custody=x', '?leg=1', '?state=gone', '?x=1', '?cursor=zz'])
        assert.equal((await call('GET', qs, undefined, ops)).status, 400, qs)
      assert.deepEqual(await ids('?custody=' + A.c), [a.id])
      assert.deepEqual(await ids('?custody=' + B.c), [c1.id, c2.id].sort())
      assert.deepEqual(await ids('?job=' + B.j.id + '&state=failed'), [c1.id])
      assert.deepEqual(await ids('?leg=' + legA), [a.id])
      assert.deepEqual(await ids('?return_event=' + hv), [a.id])
      assert.deepEqual(await ids('?state=planned&job=' + B.j.id), [c2.id])
      assert.deepEqual(await ids('?job=' + Other.j.id, lim), [])
      assert.deepEqual(await ids('?job=' + Other.j.id, reader), [dOther.id])
      assert.deepEqual(await ids('?custody=' + B.c, lim), [c1.id, c2.id].sort())
      const p1 = await list('?custody=' + B.c + '&limit=1')
      assert.ok(p1.next_cursor)
      const p2 = await list(`?custody=${B.c}&limit=1&cursor=${p1.next_cursor}`)
      assert.deepEqual([p2.items.length, p2.next_cursor], [1, undefined])
      assert.equal(
        (await call('GET', `?custody=${A.c}&cursor=${p1.next_cursor}`, undefined, ops)).status,
        400,
      )
      const one = await g(await call('GET', '/' + a.id, undefined, reader))
      assert.deepEqual(
        [
          one.id,
          one.version,
          one.custody,
          one.job,
          one.method,
          one.location,
          one.recipient,
          one.leg,
          one.return_event,
          one.reason,
          one.state,
        ],
        [a.id, 3, A.c, A.j.id, 'home', 'Nasr City', 'Owner', legA, hv, 'Customer asked', 'completed'],
      )
      assert.equal(new Date(one.planned).toISOString(), later)
      assert.ok(one.created_at && one.updated_at)
      const bare = await g(await call('GET', '/' + c2.id, undefined, ops))
      assert.deepEqual([bare.leg, bare.return_event, bare.reason], [undefined, undefined, undefined])
      assert.equal((await call('GET', '/' + dOther.id, undefined, lim)).status, 404)
      assert.equal((await call('GET', '/' + randomUUID(), undefined, ops)).status, 404)
      assert.equal((await call('GET', '/nope', undefined, ops)).status, 400)
      for (const u of [nobody, cust])
        assert.equal((await call('GET', '/' + a.id, undefined, u)).status, 403)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from release_exception where report=any($1)', [L.qcs])
      await run('delete from delivery where job=any($1)', [L.jobs])
      await run('delete from leg where id=any($1)', [legs])
      await run('delete from handover where id=any($1)', [handovers])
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
