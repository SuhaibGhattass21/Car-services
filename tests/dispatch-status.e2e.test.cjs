require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'dispatches: the crew moves a dispatch along, Operations reads and steps in',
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
      const all = await account('staff', [
          ['post_dispatches_id_status', 'organization'],
          ['get_dispatches', 'organization'],
          ['get_dispatches_id', 'organization'],
        ]),
        mine = await account('staff', [
          ['post_dispatches_id_status', 'own'],
          ['get_dispatches', 'own'],
          ['get_dispatches_id', 'own'],
        ]),
        crew = await account('staff', [
          ['post_dispatches_id_status', 'own'],
          ['get_dispatches', 'own'],
          ['get_dispatches_id', 'own'],
        ]),
        stranger = await account('staff', [
          ['post_dispatches_id_status', 'own'],
          ['get_dispatches', 'own'],
          ['get_dispatches_id', 'own'],
        ]),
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
      const base = url.replace('/requests', '/dispatches')
      const post = (id, b, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${base}/${id}/status`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
            ...(o.match === null ? {} : { 'if-match': `"${o.match ?? 1}"` }),
          },
          body: JSON.stringify(b),
        })
      }
      const get = (path, u) =>
        fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
      const dist = randomUUID()
      await q.query(`insert into district(id,code,name,boundary,active) values($1,$2,'D','{}',true)`, [
        dist,
        'dc' + tag,
      ])
      const teams = []
      const teamOf = async (status = 'busy') => {
        const id = randomUUID()
        teams.push(id)
        await q.query(`insert into team(id,district,name,skills,status) values($1,$2,$3,'[]',$4)`, [
          id,
          dist,
          'tm' + tag,
          status,
        ])
        return id
      }
      const unitOf = async (team, status = 'busy') => {
        const id = randomUUID()
        await q.query(
          `insert into fleet_unit(id,plate,kind,capacity,team,odometer,status) values($1,$2,'van','2',$3,100,$4)`,
          [id, 'pl' + id.slice(0, 8) + tag, team, status],
        )
        return id
      }
      const dispatchOf = async (jobId, team, o = {}) => {
        const id = randomUUID()
        await q.query(
          `insert into dispatch(id,job,team,district,engineer,driver,unit,origin,readiness,assigned,state)
 values($1,$2,$3,$4,$5,$6,$7,'o','{}',now()-interval '2 hours',$8)`,
          [
            id,
            jobId,
            team,
            dist,
            o.engineer ?? null,
            o.driver ?? null,
            o.unit ?? null,
            o.state ?? 'assigned',
          ],
        )
        return id
      }
      const stateOf = async (id) => (await q.query('select * from dispatch where id=$1', [id])).rows[0]
      const statusOf = async (table, id) =>
        (await q.query(`select status from ${table} where id=$1`, [id])).rows[0].status
      const refuse2 = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const mins = (n) => new Date(Date.now() - n * 60000).toISOString()
      const ev = (event, o = {}) => ({ event, captured: mins(5), ...o })

      const t1 = await teamOf(),
        t2 = await teamOf('available')
      const u1 = await unitOf(t1)
      const jA = await job(),
        jB = await job(),
        jC = await job(),
        jMine = await job({ coordinator: mine.id })
      const dA = await dispatchOf(jA.id, t1, { engineer: crew.id, unit: u1 })
      const dB = await dispatchOf(jB.id, t2, { state: 'arrived' })
      const dC = await dispatchOf(jC.id, t2, { driver: crew.id })
      const dMine = await dispatchOf(jMine.id, t2)

      // Who may call.
      assert.equal((await post(dA, ev('accept'))).status, 401)
      for (const u of [nobody, owner]) {
        assert.equal((await post(dA, ev('accept'), u)).status, 403)
        assert.equal((await get('', u)).status, 403)
        assert.equal((await get('/' + dA, u)).status, 403)
      }
      assert.equal((await get('')).status, 401)

      // Invalid input.
      for (const b of [
        {},
        { event: 'accept' },
        { captured: mins(5) },
        ev('teleport'),
        ev('fail'),
        ev('cancel'),
        ev('fail', { reason: ' ' }),
        ev('accept', { extra: 1 }),
        ev('accept', { captured: 'noon' }),
        ev('accept', { captured: '2026-01-01T10:00:00' }),
      ])
        assert.equal((await post(dA, b, all)).status, 400, JSON.stringify(b))
      assert.equal((await post(dA, ev('accept'), all, { nokey: true })).status, 400)
      assert.equal((await post(dA, ev('accept'), all, { match: null })).status, 400)
      assert.equal((await post('nope', ev('accept'), all)).status, 400)
      await refuse2(await post(randomUUID(), ev('accept'), all), 404, 'NOT_FOUND')
      assert.equal((await stateOf(dA)).state, 'assigned')

      // Crew who are not on this dispatch cannot see it; Operations by job reach can.
      await refuse2(await post(dA, ev('accept'), stranger), 404, 'NOT_FOUND')
      await refuse2(await post(dMine, ev('accept'), crew), 404, 'NOT_FOUND')

      // Order matters.
      await refuse2(await post(dA, ev('arrive'), crew), 409, 'INVALID_TRANSITION')
      await refuse2(await post(dA, ev('finish'), crew), 409, 'INVALID_TRANSITION')
      await refuse2(await post(dA, ev('accept'), crew, { match: 7 }), 412, 'STALE_VERSION')

      // The time must be real.
      await refuse2(
        await post(dA, ev('accept', { captured: new Date(Date.now() + 3600000).toISOString() }), crew),
        422,
        'INVALID_CAPTURE',
      )
      await refuse2(
        await post(
          dA,
          ev('accept', { captured: new Date(Date.now() - 5 * 3600000).toISOString() }),
          crew,
        ),
        422,
        'INVALID_CAPTURE',
      )
      assert.equal((await stateOf(dA)).version, 1)

      // The crew walks it through.
      const key = randomUUID()
      const sent = ev('accept')
      const accepted = await post(dA, sent, crew, { key })
      assert.equal(accepted.status, 200, JSON.stringify(await accepted.clone().json()))
      assert.equal(accepted.headers.get('etag'), '"2"')
      const rec = await accepted.json()
      assert.deepEqual([rec.id, rec.version, rec.state, rec.related], [dA, 2, 'accepted', [jA.id]])
      const row1 = await stateOf(dA)
      assert.deepEqual([row1.state, row1.version, row1.accepted instanceof Date], ['accepted', 2, true])
      // Same key: same receipt, nothing more. Changed content: conflict.
      const again = await post(dA, sent, crew, { key })
      assert.equal(again.status, 200)
      assert.equal((await again.json()).version, 2)
      assert.equal((await stateOf(dA)).version, 2)
      assert.equal((await post(dA, { ...sent, event: 'arrive' }, crew, { key })).status, 409)
      assert.equal(await statusOf('team', t1), 'busy')

      assert.equal((await post(dA, ev('arrive'), crew, { match: 2 })).status, 200)
      assert.equal((await stateOf(dA)).arrived instanceof Date, true)
      // Arrival cannot be reported before acceptance.
      const done = await post(dA, ev('finish'), crew, { match: 3 })
      assert.equal(done.status, 200)
      assert.equal((await done.json()).state, 'completed')
      const fin = await stateOf(dA)
      assert.deepEqual([fin.state, fin.version, fin.finished instanceof Date], ['completed', 4, true])
      // Finished: the team and unit are free again.
      assert.equal(await statusOf('team', t1), 'available')
      assert.equal(await statusOf('fleet_unit', u1), 'available')
      await refuse2(await post(dA, ev('accept'), crew, { match: 4 }), 409, 'INVALID_TRANSITION')
      const audit = (
        await q.query(`select action from audit_event where target=$1 order by occurred, action`, [dA])
      ).rows.map((r) => r.action)
      assert.deepEqual(audit.sort(), ['dispatch_accept', 'dispatch_arrive', 'dispatch_finish'])

      // Failure keeps the attempt and says why. Crew cannot cancel.
      await refuse2(await post(dC, ev('cancel', { reason: 'no' }), crew), 403, 'CREW_CANNOT_CANCEL')
      const failed = await post(dC, ev('fail', { reason: 'Flat tyre' }), crew)
      assert.equal(failed.status, 200, JSON.stringify(await failed.clone().json()))
      const fc = await stateOf(dC)
      assert.deepEqual([fc.state, fc.reason, fc.finished instanceof Date], ['failed', 'Flat tyre', true])
      await refuse2(await post(dC, ev('accept'), crew, { match: 2 }), 409, 'INVALID_TRANSITION')

      // Operations can cancel and can also step in for the crew.
      const cancelled = await post(dB, ev('cancel', { reason: 'Customer left' }), all)
      assert.equal(cancelled.status, 200)
      const fb = await stateOf(dB)
      assert.deepEqual([fb.state, fb.reason], ['cancelled', 'Customer left'])
      assert.equal(await statusOf('team', t2), 'available')
      assert.equal((await post(dMine, ev('accept'), mine)).status, 200)
      assert.equal((await stateOf(dMine)).state, 'accepted')

      // Reads.
      const one = await get('/' + dA, all)
      assert.equal(one.status, 200)
      assert.equal(one.headers.get('etag'), '"4"')
      assert.equal(one.headers.get('cache-control'), 'no-store')
      const shown = await one.json()
      assert.deepEqual(Object.keys(shown).sort(), [
        'accepted',
        'arrived',
        'assigned',
        'created_at',
        'district',
        'engineer',
        'finished',
        'id',
        'job',
        'origin',
        'readiness',
        'state',
        'team',
        'unit',
        'updated_at',
        'version',
      ])
      assert.equal(shown.state, 'completed')
      assert.equal((await get('/nope', all)).status, 400)
      assert.equal((await get('/' + randomUUID(), all)).status, 404)
      assert.equal((await get('/' + dA, crew)).status, 200)
      assert.equal((await get('/' + dB, crew)).status, 404)
      assert.equal((await get('/' + dA, stranger)).status, 404)
      for (const b of [
        '?limit=0',
        '?job=nope',
        '?state=lost',
        '?team=nope',
        '?cursor=zzz',
        '?unknown=1',
      ])
        assert.equal((await get(b, all)).status, 400, b)

      const ids = async (qs, u) => (await (await get(qs, u)).json()).items.map((i) => i.id)
      assert.deepEqual(await ids(`?team=${t1}`, all), [dA])
      assert.deepEqual((await ids(`?team=${t2}`, all)).sort(), [dB, dC, dMine].sort())
      assert.deepEqual(await ids(`?team=${t2}&state=failed`, all), [dC])
      assert.deepEqual(await ids(`?job=${jB.id}`, all), [dB])
      assert.deepEqual(await ids(`?engineer=${crew.id}`, all), [dA])
      assert.deepEqual(await ids(`?driver=${crew.id}`, all), [dC])
      assert.deepEqual(await ids(`?unit=${u1}`, all), [dA])
      assert.deepEqual(await ids(`?district=${dist}&team=${t1}`, all), [dA])
      // The crew only see their own.
      assert.deepEqual((await ids(`?district=${dist}`, crew)).sort(), [dA, dC].sort())
      assert.deepEqual(await ids(`?district=${dist}`, stranger), [])
      const p1 = await (await get(`?district=${dist}&team=${t2}&limit=2`, all)).json()
      assert.equal(p1.items.length, 2)
      assert.ok(p1.next_cursor)
      const p2 = await (
        await get(
          `?district=${dist}&team=${t2}&limit=2&cursor=${encodeURIComponent(p1.next_cursor)}`,
          all,
        )
      ).json()
      assert.equal(p2.items.length, 1)
      assert.deepEqual([...p1.items, ...p2.items].map((i) => i.id).sort(), [dB, dC, dMine].sort())
      assert.equal(
        (await get(`?team=${t1}&cursor=${encodeURIComponent(p1.next_cursor)}`, all)).status,
        400,
      )
      const after = new Date(Date.now() + 60000).toISOString()
      assert.deepEqual(await ids(`?team=${t2}&updated_after=${after}`, all), [])
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
      await run(
        `delete from audit_event where target in (select id from dispatch where job in ${jobs})`,
        [L.vehicles],
      )
      await run('delete from audit_event where actor=any($1)', [made])
      await run('delete from task where id=any($1)', [L.tasks])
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
