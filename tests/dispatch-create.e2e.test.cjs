require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'dispatch: Operations sends a local, qualified, on-shift team to a job',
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
      const all = await account('staff', [['post_jobs_id_dispatch', 'organization']]),
        dep = await account('staff', [['post_jobs_id_dispatch', 'department']]),
        mine = await account('staff', [['post_jobs_id_dispatch', 'own']]),
        nobody = await account('staff'),
        owner = await account('customer'),
        other = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
      const get = (path, u) =>
        fetch(`${(url + '').replace('/requests', '/work-orders')}${path}`, {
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
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const post = (jobId, body, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url.replace('/requests', '/jobs')}/${jobId}/dispatch`, {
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
      const district = async (active = true) => {
        const id = randomUUID()
        await q.query(`insert into district(id,code,name,boundary,active) values($1,$2,'D','{}',$3)`, [
          id,
          'dc' + id.slice(0, 8) + tag,
          active,
        ])
        return id
      }
      const teamIn = async (dist, status = 'available') => {
        const id = randomUUID()
        await q.query(`insert into team(id,district,name,skills,status) values($1,$2,$3,'[]',$4)`, [
          id,
          dist,
          'tm' + tag,
          status,
        ])
        return id
      }
      const member = (team, staff, o = {}) =>
        q.query(`insert into team_member(id,team,staff,starts,ends) values($1,$2,$3,$4,$5)`, [
          randomUUID(),
          team,
          staff,
          o.starts ?? new Date(Date.now() - 86400000),
          o.ends ?? null,
        ])
      const shift = (staff, o = {}) =>
        q.query(`insert into shift(id,staff,starts,ends,state) values($1,$2,$3,$4,$5)`, [
          randomUUID(),
          staff,
          o.starts ?? new Date(Date.now() - 3600000),
          o.ends ?? new Date(Date.now() + 8 * 3600000),
          o.state ?? 'planned',
        ])
      const unitOf = async (team, status = 'available') => {
        const id = randomUUID()
        await q.query(
          `insert into fleet_unit(id,plate,kind,capacity,team,odometer,status) values($1,$2,'van','2',$3,100,$4)`,
          [id, 'pl' + id.slice(0, 8) + tag, team, status],
        )
        return id
      }
      const providerOf = async (kind = 'tow', active = true) => {
        const id = randomUUID()
        providers.push(id)
        await q.query(
          `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'W',$2,false,'+201000000009','a','[]','[]',$3)`,
          [id, kind, active],
        )
        return id
      }
      const staffOn = async (team) => {
        const s = await account('staff')
        await member(team, s.id)
        await shift(s.id)
        return s
      }
      const jobIn = async (dist, o = {}) => {
        const j = await job(o)
        if (dist) await q.query(`update request set district=$1 where id=$2`, [dist, j.req])
        return j
      }
      const dA = await district(),
        dB = await district()
      const tA = await teamIn(dA),
        tB = await teamIn(dB)
      const eng = await staffOn(tA),
        tech = await staffOn(tA),
        drv = await staffOn(tA)
      const uA = await unitOf(tA),
        tow = await providerOf()
      const ready = (o = {}) => ({
        qualifications: true,
        equipment: true,
        supplies: true,
        vehicle_ready: true,
        checklist: [randomUUID()],
        ...o,
      })
      const eta = () => new Date(Date.now() + 3600000).toISOString()
      const body = (o = {}) => ({
        team: tA,
        eta: eta(),
        origin: ' Nasr City ',
        readiness: ready(),
        ...o,
      })
      const jb = await jobIn(dA)
      const dispatchesOf = async (id) =>
        (await q.query(`select * from dispatch where job=$1 order by created_at`, [id])).rows
      const jobVersion = async (id) =>
        (await q.query(`select version from job where id=$1`, [id])).rows[0].version

      // Access and shape.
      assert.equal((await post(jb.id, body(), null)).status, 401)
      for (const u of [nobody, owner]) assert.equal((await post(jb.id, body(), u)).status, 403)
      assert.equal((await post(jb.id, body(), all, { nokey: true })).status, 400)
      assert.equal((await post(jb.id, body(), all, { match: null })).status, 400)
      assert.equal((await post('nope', body(), all)).status, 400)
      for (const bad of [
        {},
        [],
        body({ team: undefined }),
        body({ team: 'nope' }),
        body({ eta: undefined }),
        body({ eta: 'soon' }),
        body({ origin: undefined }),
        body({ origin: ' ' }),
        body({ readiness: undefined }),
        body({ readiness: ready({ equipment: 'yes' }) }),
        body({ readiness: ready({ checklist: undefined }) }),
        body({ readiness: ready({ checklist: ['nope'] }) }),
        body({ readiness: { ...ready(), extra: 1 } }),
        body({ engineer: 'nope' }),
        body({ unit: 5 }),
        body({ destination: ' ' }),
        { ...body(), extra: 1 },
      ])
        assert.equal((await post(jb.id, bad, all)).status, 400, JSON.stringify(bad).slice(0, 90))
      const dup = ready({ checklist: ['a', 'a'].map(() => 'b7e2f6a0-1111-4222-8333-444455556666') })
      assert.equal((await post(jb.id, body({ readiness: dup }), all)).status, 400)
      await refuse(await post(randomUUID(), body(), all), 404, 'NOT_FOUND')
      await refuse(await post(jb.id, body(), dep), 404, 'NOT_FOUND')
      await refuse(await post(jb.id, body(), all, { match: 4 }), 412, 'STALE_VERSION')
      for (const state of ['ready', 'released', 'closed', 'terminated'])
        await refuse(await post((await jobIn(dA, { state })).id, body(), all), 409, 'JOB_NOT_OPEN')

      // The district comes from the request, and only a local, available team will do.
      await refuse(await post((await jobIn(null)).id, body(), all), 409, 'NO_DISTRICT')
      await refuse(await post((await jobIn(await district(false))).id, body(), all), 409, 'NO_DISTRICT')
      await refuse(await post(jb.id, body({ team: tB }), all), 422, 'CROSS_DISTRICT')
      await refuse(await post(jb.id, body({ team: randomUUID() }), all), 422, 'INVALID_TEAM')
      for (const status of ['busy', 'returning', 'unavailable']) {
        await q.query(`update team set status=$2 where id=$1`, [tA, status])
        await refuse(await post(jb.id, body(), all), 409, 'TEAM_UNAVAILABLE')
      }
      await q.query(`update team set status='available' where id=$1`, [tA])

      // Time and readiness.
      await refuse(
        await post(jb.id, body({ eta: new Date(Date.now() - 60000).toISOString() }), all),
        422,
        'INVALID_ETA',
      )
      for (const flag of ['qualifications', 'equipment', 'supplies', 'vehicle_ready'])
        await refuse(
          await post(jb.id, body({ readiness: ready({ [flag]: false }) }), all),
          422,
          'NOT_READY',
        )

      // The crew: active staff on this team, on shift, and not already out on another dispatch.
      await refuse(
        await post(jb.id, body({ engineer: eng.id, technician: eng.id }), all),
        422,
        'INVALID_CREW',
      )
      await refuse(await post(jb.id, body({ engineer: randomUUID() }), all), 422, 'INVALID_CREW')
      const stranger = await account('staff')
      await shift(stranger.id)
      await refuse(await post(jb.id, body({ engineer: stranger.id }), all), 422, 'NOT_ON_TEAM')
      const elsewhere = await account('staff')
      await member(tB, elsewhere.id)
      await shift(elsewhere.id)
      await refuse(await post(jb.id, body({ driver: elsewhere.id }), all), 422, 'NOT_ON_TEAM')
      const left = await account('staff')
      await member(tA, left.id, { ends: new Date(Date.now() - 1000) })
      await shift(left.id)
      await refuse(await post(jb.id, body({ driver: left.id }), all), 422, 'NOT_ON_TEAM')
      for (const [label, o] of [
        ['no shift', null],
        ['a cancelled shift', { state: 'cancelled' }],
        ['a completed shift', { state: 'completed' }],
        [
          'a shift that ended',
          { starts: new Date(Date.now() - 7200000), ends: new Date(Date.now() - 3600000) },
        ],
        [
          'a shift that has not started',
          { starts: new Date(Date.now() + 3600000), ends: new Date(Date.now() + 7200000) },
        ],
      ]) {
        const s = await account('staff')
        await member(tA, s.id)
        if (o) await shift(s.id, o)
        await refuse(await post(jb.id, body({ technician: s.id }), all), 422, 'NOT_ON_SHIFT')
      }
      // A person out on a live dispatch cannot be sent to another.
      const busyJob = await jobIn(dA),
        tA2 = await teamIn(dA)
      await q.query(
        `insert into dispatch(id,job,team,district,engineer,origin,readiness,assigned,state) values($1,$2,$3,$4,$5,'o','{}',now(),'accepted')`,
        [randomUUID(), busyJob.id, tA2, dA, drv.id],
      )
      await refuse(await post(jb.id, body({ driver: drv.id }), all), 409, 'CREW_BUSY')
      // A finished dispatch frees them.
      await q.query(`update dispatch set state='completed' where job=$1`, [busyJob.id])

      // The unit and the tow provider.
      const maint = await unitOf(tA, 'maintenance'),
        foreignUnit = await unitOf(tB)
      for (const unit of [maint, foreignUnit, randomUUID()])
        await refuse(await post(jb.id, body({ unit }), all), 422, 'INVALID_UNIT')
      for (const tp of [await providerOf('supplier'), await providerOf('tow', false), randomUUID()])
        await refuse(await post(jb.id, body({ tow_provider: tp }), all), 422, 'INVALID_PROVIDER')
      assert.deepEqual(await dispatchesOf(jb.id), [], 'a refusal dispatches nothing')
      assert.equal(
        (await q.query(`select status from team where id=$1`, [tA])).rows[0].status,
        'available',
      )

      // A full dispatch records the assignment and holds the team and unit.
      const key = randomUUID(),
        full = body({
          engineer: eng.id,
          technician: tech.id,
          driver: drv.id,
          unit: uA,
          tow_provider: tow,
          destination: ' Workshop 4 ',
          route: ' Ring road ',
          readiness: ready({ notes: ' Winch checked ' }),
        })
      const v0 = await jobVersion(jb.id)
      const ok = await post(jb.id, full, all, { key, match: v0 })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual(
        [receipt.version, receipt.state, receipt.related],
        [1, 'assigned', [jb.id, tA, uA]],
      )
      assert.equal(ok.headers.get('etag'), '"1"')
      const [d] = await dispatchesOf(jb.id)
      assert.deepEqual(
        [d.id, d.team, d.district, d.engineer, d.technician, d.driver, d.unit, d.tow_provider, d.state],
        [receipt.id, tA, dA, eng.id, tech.id, drv.id, uA, tow, 'assigned'],
      )
      assert.deepEqual(
        [d.origin, d.destination, d.route, d.accepted, d.arrived, d.finished, d.reason],
        ['Nasr City', 'Workshop 4', 'Ring road', null, null, null, null],
      )
      assert.equal(d.eta.toISOString(), full.eta)
      assert.deepEqual(
        d.readiness,
        { ...full.readiness, notes: 'Winch checked', district: dA },
        'the snapshot keeps the district',
      )
      assert.ok(d.assigned)
      assert.equal((await q.query(`select status from team where id=$1`, [tA])).rows[0].status, 'busy')
      assert.equal(
        (await q.query(`select status from fleet_unit where id=$1`, [uA])).rows[0].status,
        'busy',
      )
      assert.equal(await jobVersion(jb.id), v0 + 1)
      assert.equal(
        (
          await q.query(
            `select 1 from audit_event where target=$1 and action='job_dispatch' and actor=$2`,
            [d.id, all.p],
          )
        ).rowCount,
        1,
      )
      assert.deepEqual(
        await (await post(jb.id, full, all, { key, match: v0 })).json(),
        receipt,
        'replay',
      )
      await refuse(
        await post(jb.id, { ...full, origin: 'Elsewhere' }, all, { key, match: v0 }),
        409,
        'IDEMPOTENCY_CONFLICT',
      )
      assert.equal((await dispatchesOf(jb.id)).length, 1)
      await refuse(
        await post(jb.id, body({ team: tA2 }), all, { match: v0 + 1 }),
        409,
        'DISPATCH_EXISTS',
      )

      // The team and unit are now held, and so is the crew.
      const j2 = await jobIn(dA)
      await refuse(await post(j2.id, body(), all), 409, 'TEAM_UNAVAILABLE')
      await member(tA2, drv.id)
      await refuse(await post(j2.id, body({ team: tA2, driver: drv.id }), all), 409, 'CREW_BUSY')
      await refuse(await post(j2.id, body({ team: tA2, unit: uA }), all), 422, 'INVALID_UNIT')

      // A team alone is enough, and reach decides which jobs.
      const lone = await post(j2.id, body({ team: tA2 }), all)
      assert.equal(lone.status, 200, JSON.stringify(await lone.clone().json()))
      const [ld] = await dispatchesOf(j2.id)
      assert.deepEqual(
        [ld.engineer, ld.unit, ld.destination, ld.route, ld.tow_provider],
        [null, null, null, null, null],
      )
      const tA3 = await teamIn(dA)
      const mineJob = await jobIn(dA, { coordinator: mine.id })
      assert.equal((await post(mineJob.id, body({ team: tA3 }), mine)).status, 200)
      const tA4 = await teamIn(dA)
      await refuse(await post((await jobIn(dA)).id, body({ team: tA4 }), mine), 404, 'NOT_FOUND')
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
      await run(
        `delete from audit_event where target in (select id from dispatch where job in ${jobs})`,
        [L.vehicles],
      )
      await run('delete from audit_event where actor=any($1)', [made])
      await run(`delete from dispatch where job in ${jobs}`, [L.vehicles])
      await run('delete from team_member where staff in (select id from staff where actor=any($1))', [
        made,
      ])
      await run('delete from shift where staff in (select id from staff where actor=any($1))', [made])
      await run('delete from fleet_unit where plate like $1', ['pl%' + tag])
      await run('delete from team where name=$1', ['tm' + tag])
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
      await run('delete from district where code like $1', ['dc%' + tag])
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
