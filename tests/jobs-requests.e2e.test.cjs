require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'requests: intake by customers, representatives and call center, and the staff list',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'rq' + randomBytes(4).toString('hex'),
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
      const all = await account('staff', [
          ['get_requests', 'organization'],
          ['post_requests', 'organization'],
        ]),
        dep = await account('staff', [['get_requests', 'department']]),
        mine = await account('staff', [['get_requests', 'own']]),
        coord = await account('staff', [['get_requests', 'own']]),
        nobody = await account('staff'),
        owner = await account('customer'),
        rep = await account('customer'),
        other = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
      const get = (p, u) => fetch(url + p, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
      const post = (body, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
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

      const service = async (priority, active = true) => {
        const id = await newService()
        await q.query(`update service set priority=$2,active=$3 where id=$1`, [id, priority, active])
        return id
      }
      const sEm = await service('emergency'),
        sSch = await service('scheduled'),
        sBoth = await service('either'),
        sOff = await service('either', false)
      const own = async (customer, v) =>
        q.query(
          `insert into ownership(id,customer,vehicle,starts,declaration) values($1,$2,$3,now(),now())`,
          [(L.owns.push(randomUUID()), L.owns.at(-1)), customer.id, v],
        )
      const car = async () => {
        const id = randomUUID()
        L.vehicles.push(id)
        await q.query(
          `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
          [id, make, model, id.slice(0, 8)],
        )
        return id
      }
      const v1 = vehicle,
        v2 = await car(),
        v3 = await car()
      await own(owner, v1)
      await own(owner, v2)
      await own(other, v3)
      const triage = {
        starts: 'no',
        smoke: 'no',
        leak: 'no',
        hot: 'no',
        fuel_smell: 'no',
        road_hazard: 'no',
        preference: 'onsite',
      }
      const soon = new Date(Date.now() + 2 * 86400_000).toISOString()
      const base = {
        vehicle: v1,
        service_ids: [sBoth],
        issue: 'Noise',
        priority: 'scheduled',
        method: 'pickup',
        address: 'Street 1',
        preferred_at: soon,
      }
      const rec = async (id) => (await q.query('select * from request where id=$1', [id])).rows[0]
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }

      // Access and shape.
      assert.equal((await post(base, null)).status, 401)
      assert.equal((await post(base, nobody)).status, 403)
      assert.equal((await post(base, owner, { nokey: true })).status, 400)
      const { vehicle: _v, ...noVehicle } = base
      for (const bad of [
        noVehicle,
        { ...base, service_ids: [] },
        { ...base, service_ids: [sBoth, sBoth] },
        { ...base, issue: ' ' },
        { ...base, priority: 'now' },
        { ...base, method: 'fly' },
        { ...base, extra: 1 },
        { ...base, address: undefined },
        { ...base, address: undefined, lat: 30 },
        { ...base, lat: 91, lon: 0 },
        { ...base, preferred_at: undefined },
        { ...base, preferred_at: 'tomorrow' },
        { ...base, priority: 'emergency', preferred_at: undefined },
        { ...base, triage: { ...triage, starts: 'maybe' } },
        { ...base, customer: 'nope' },
        { ...base, authorization: 'nope' },
      ])
        assert.equal((await post(bad, owner)).status, 400, JSON.stringify(bad).slice(0, 80))
      await refuse(
        await post({ ...base, preferred_at: '2020-01-01T00:00:00Z' }, owner),
        422,
        'INVALID_TIME',
      )
      await refuse(
        await post(
          { ...base, preferred_at: new Date(Date.now() + 400 * 86400_000).toISOString() },
          owner,
        ),
        422,
        'INVALID_TIME',
      )
      await refuse(await post({ ...base, vehicle: v3 }, owner), 422, 'INVALID_VEHICLE')
      await refuse(await post({ ...base, vehicle: randomUUID() }, owner), 422, 'INVALID_VEHICLE')
      await refuse(await post({ ...base, service_ids: [sOff] }, owner), 422, 'INVALID_SERVICES')
      await refuse(await post({ ...base, service_ids: [sEm] }, owner), 422, 'INVALID_SERVICES')
      await refuse(await post({ ...base, service_ids: [randomUUID()] }, owner), 422, 'INVALID_SERVICES')
      await refuse(await post({ ...base, customer: other.id }, owner), 403, 'NOT_AUTHORIZED')
      await refuse(await post(base, all), 422, 'CUSTOMER_REQUIRED')
      await refuse(await post({ ...base, customer: randomUUID() }, all), 422, 'INVALID_CUSTOMER')
      assert.equal(
        (await q.query('select count(*)::int n from request where vehicle=any($1)', [L.vehicles]))
          .rows[0].n,
        0,
        'refusals create nothing',
      )

      // A customer for themselves: scheduled.
      const key = randomUUID()
      const ok = await post(base, owner, { key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual([receipt.version, receipt.state, receipt.related], [1, 'submitted', undefined])
      assert.equal(ok.headers.get('etag'), '"1"')
      const r = await rec(receipt.id)
      assert.deepEqual(
        [
          r.owner,
          r.creator,
          r.channel,
          r.verification,
          r.priority,
          r.method,
          r.hazard,
          r.state,
          r.address,
        ],
        [owner.id, owner.p, 'app', 'otp', 'scheduled', 'pickup', false, 'submitted', 'Street 1'],
      )
      assert.ok(/^RQ-[0-9A-F]{12}$/.test(r.ref) && r.verified_at && r.contact_name === 'C')
      assert.equal(r.preferred_at.toISOString(), soon)
      const items = (await q.query('select service from request_item where request=$1', [r.id])).rows
      assert.deepEqual(
        items.map((x) => x.service),
        [sBoth],
      )
      assert.equal((await q.query('select 1 from triage where request=$1', [r.id])).rowCount, 0)
      assert.deepEqual(await (await post(base, owner, { key })).json(), receipt, 'replay')
      await refuse(await post({ ...base, issue: 'Other' }, owner, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      assert.equal(
        (await q.query('select count(*)::int n from request where vehicle=$1', [v1])).rows[0].n,
        1,
      )

      // An emergency with triage and a pin. A hazard answer sets the hazard flag. A second open request for the same vehicle is flagged.
      const em = await post(
        {
          vehicle: v1,
          service_ids: [sEm, sBoth],
          issue: 'Smoke',
          priority: 'emergency',
          method: 'roadside',
          lat: 30.0444,
          lon: 31.2357,
          triage: { ...triage, smoke: 'yes', notes: 'n' },
        },
        owner,
      )
      assert.equal(em.status, 200)
      const emr = await em.json()
      assert.deepEqual(emr.related, [receipt.id], 'suspected duplicate')
      const er = await rec(emr.id)
      assert.deepEqual(
        [er.hazard, er.priority, Number(er.lat), Number(er.lon), er.preferred_at],
        [true, 'emergency', 30.0444, 31.2357, null],
      )
      const tr = (await q.query('select * from triage where request=$1', [emr.id])).rows[0]
      assert.deepEqual([tr.smoke, tr.notes, tr.verification], ['yes', 'n', 'required'])
      assert.equal((await q.query('select 1 from request_item where request=$1', [emr.id])).rowCount, 2)
      // Cancelled requests are not duplicates.
      await q.query(`update request set state='cancelled' where id=any($1)`, [[receipt.id, emr.id]])
      const again = await (await post({ ...base, vehicle: v2 }, owner)).json()
      assert.equal(again.related, undefined)
      const dupAgain = await (await post({ ...base, vehicle: v1 }, owner)).json()
      assert.equal(dupAgain.related, undefined)

      // A representative needs a current authorization from the owner for that vehicle.
      const repRequest = await post({ ...base, vehicle: v2 }, owner)
      const rr = (await repRequest.json()).id
      const auth = async (o = {}) => {
        const id = randomUUID()
        L.reps.push(id)
        await q.query(
          `insert into representative(id,owner,request,name,phone,delegate,can_request,pickup,collection,authorized_at,revoked_at)
 values($1,$2,$3,'R',$4,$5,$6,true,true,now(),$7)`,
          [
            id,
            owner.id,
            o.request ?? rr,
            '+201000000077',
            o.delegate ?? rep.p,
            o.can ?? true,
            o.revoked ?? null,
          ],
        )
        return id
      }
      const good = await auth(),
        noCan = await auth({ can: false }),
        revoked = await auth({ revoked: new Date() }),
        someone = await auth({ delegate: other.p })
      const asOwner = { ...base, vehicle: v2, customer: owner.id }
      await refuse(await post(asOwner, rep), 403, 'NOT_AUTHORIZED')
      for (const a of [noCan, revoked, someone, randomUUID()])
        await refuse(await post({ ...asOwner, authorization: a }, rep), 403, 'NOT_AUTHORIZED')
      await refuse(
        await post({ ...asOwner, vehicle: v1, authorization: good }, rep),
        403,
        'NOT_AUTHORIZED',
      )
      const viaRep = await post({ ...asOwner, authorization: good }, rep)
      assert.equal(viaRep.status, 200, JSON.stringify(await viaRep.clone().json()))
      const vr = await rec((await viaRep.json()).id)
      assert.deepEqual([vr.owner, vr.creator, vr.channel], [owner.id, rep.p, 'app'])

      // Call center staff for a customer.
      const cc = await post({ ...base, customer: owner.id, vehicle: v2 }, all)
      assert.equal(cc.status, 200, JSON.stringify(await cc.clone().json()))
      const cr = await rec((await cc.json()).id)
      assert.deepEqual(
        [cr.owner, cr.creator, cr.channel, cr.verification],
        [owner.id, all.p, 'call_center', 'manual'],
      )
      await refuse(await post({ ...base, customer: other.id }, all), 422, 'INVALID_VEHICLE')

      // The staff list.
      assert.equal((await get('')).status, 401)
      for (const u of [owner, nobody]) assert.equal((await get('', u)).status, 403)
      for (const bad of [
        '?limit=0',
        '?state=nope',
        '?owner=x',
        '?vehicle=x',
        '?district=x',
        '?creator=x',
        '?parent_job=x',
        '?cursor=zzz',
      ])
        assert.equal((await get(bad, all)).status, 400, bad)
      const ids = async (p, u) => (await (await get(p, u)).json()).items.map((x) => x.id)
      const mineAll = await ids('?owner=' + owner.id, all)
      assert.equal(mineAll.length, 7)
      assert.deepEqual(
        (await ids('?owner=' + owner.id + '&state=cancelled', all)).sort(),
        [receipt.id, emr.id].sort(),
      )
      assert.deepEqual(await ids('?creator=' + all.p, all), [cr.id])
      assert.deepEqual(await ids('?creator=' + rep.p, all), [vr.id])
      assert.deepEqual(await ids('?vehicle=' + v3, all), [])
      const shown = (await (await get('?creator=' + rep.p, all)).json()).items[0]
      assert.deepEqual(
        Object.keys(shown).sort(),
        [
          'channel',
          'contact_name',
          'created_at',
          'creator',
          'guest_phone',
          'hazard',
          'id',
          'issue',
          'method',
          'owner',
          'priority',
          'preferred_at',
          'ref',
          'state',
          'updated_at',
          'vehicle',
          'verification',
          'verified_at',
          'version',
          'address',
        ].sort(),
      )
      const em1 = (await (await get('?owner=' + owner.id + '&state=cancelled', all)).json()).items.find(
        (x) => x.id === emr.id,
      )
      assert.ok(em1)
      assert.deepEqual([em1.lat, em1.lon, em1.hazard], [30.0444, 31.2357, true])
      // Reach: the creator sees what they created, a coordinator the request of their job, tasks widen it.
      assert.deepEqual(await ids('?owner=' + owner.id, dep), [])
      assert.deepEqual(await ids('?owner=' + owner.id, mine), [])
      const role = randomUUID()
      roles.push(role)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [role, 'tk' + tag])
      const task = async (col, id, department, ownerId = null) => {
        const t = randomUUID()
        L.tasks.push(t)
        await q.query(
          `insert into task(id,department,role,${col},kind,target_type,target,owner,state) values($1,$2,$3,$4,'k','t',$5,$6,'queued')`,
          [t, department, role, id, randomUUID(), ownerId],
        )
      }
      await task('request', cr.id, dept)
      assert.deepEqual(await ids('?owner=' + owner.id, dep), [cr.id])
      await task('request', vr.id, dept, mine.id)
      assert.deepEqual(await ids('?owner=' + owner.id, mine), [vr.id])
      const jobId = randomUUID()
      L.jobs.push(jobId)
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,'active')`,
        [jobId, 'J' + tag, receipt.id, v1, coord.id],
      )
      assert.deepEqual(await ids('?owner=' + owner.id, coord), [receipt.id])
      // Paging.
      const p1 = await (await get('?owner=' + owner.id + '&limit=4', all)).json()
      assert.equal(p1.items.length, 4)
      const p2 = await (
        await get('?owner=' + owner.id + '&limit=4&cursor=' + encodeURIComponent(p1.next_cursor), all)
      ).json()
      assert.deepEqual(
        [...p1.items, ...p2.items].map((x) => x.id),
        mineAll,
      )
      assert.equal(p2.next_cursor, undefined)
      assert.equal(
        (await get('?limit=4&cursor=' + encodeURIComponent(p1.next_cursor), all)).status,
        400,
        'a cursor belongs to its filters',
      )
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from task where id=any($1)', [L.tasks])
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
