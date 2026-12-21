require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'field: the crew sees their own assignments, brief and authorized work',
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
      const crew = await account('staff', [
          ['get_field_assignments', 'own'],
          ['get_field_assignments_id_brief', 'own'],
          ['get_field_assignments_id_work', 'own'],
        ]),
        crew2 = await account('staff', [
          ['get_field_assignments', 'own'],
          ['get_field_assignments_id_brief', 'own'],
          ['get_field_assignments_id_work', 'own'],
        ]),
        nobody = await account('staff'),
        owner = await account('customer'),
        other = await account('customer')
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

      const ops = nobody
      const base = url.replace('/requests', '/field/assignments')
      const get = (path, u) =>
        fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
      const refuse2 = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const dist = randomUUID(),
        team = randomUUID()
      await q.query(`insert into district(id,code,name,boundary,active) values($1,$2,'D','{}',true)`, [
        dist,
        'dc' + tag,
      ])
      await q.query(`insert into team(id,district,name,skills,status) values($1,$2,$3,'[]','busy')`, [
        team,
        dist,
        'tm' + tag,
      ])
      const dispatchOf = async (jobId, o) => {
        const id = randomUUID()
        await q.query(
          `insert into dispatch(id,job,team,district,engineer,technician,driver,origin,destination,eta,readiness,assigned,state)
 values($1,$2,$3,$4,$5,$6,$7,'Depot',$8,$9,$10::jsonb,now()-interval '2 hours',$11)`,
          [
            id,
            jobId,
            team,
            dist,
            o.engineer ?? null,
            o.technician ?? null,
            o.driver ?? null,
            o.destination ?? null,
            o.eta ?? null,
            JSON.stringify(o.readiness ?? { checklist: [] }),
            o.state,
          ],
        )
        return id
      }
      const c1 = randomUUID(),
        c2 = randomUUID()
      const jA = await job(),
        jB = await job(),
        jC = await job()
      await q.query(
        `update request set issue='Brakes squeal', hazard=true, contact_name='Mona' where id=$1`,
        [jA.req],
      )
      const eta = new Date(Date.now() + 3600000)
      const dA = await dispatchOf(jA.id, {
        engineer: crew.id,
        state: 'accepted',
        destination: 'Workshop 7',
        eta,
        readiness: { qualifications: true, checklist: [c1, c2] },
      })
      const dB = await dispatchOf(jB.id, { driver: crew.id, state: 'arrived' })
      const dDone = await dispatchOf(jB.id, { technician: crew.id, state: 'completed' })
      const dOther = await dispatchOf(jC.id, { engineer: crew2.id, state: 'assigned' })
      const w1 = await work(jA, 'authorized'),
        w2 = await work(jA, 'in_progress'),
        w3 = await work(jA, 'pending'),
        w4 = await work(jA, 'cancelled'),
        w5 = await work(jA, 'completed')
      await q.query(`update work_order set due=$2, notes='internal' where id=$1`, [w1, eta])
      assert.ok(w3 && w4 && w5)

      // Who may call.
      for (const p of ['', '/' + dA + '/brief', '/' + dA + '/work'])
        assert.equal((await get(p)).status, 401)
      for (const u of [nobody, owner])
        for (const p of ['', '/' + dA + '/brief', '/' + dA + '/work'])
          assert.equal((await get(p, u)).status, 403, p)

      // The list is the caller's own assignments.
      const ids = async (qs, u) => (await (await get(qs, u)).json()).items.map((i) => i.id)
      assert.deepEqual(await ids('', crew), [dA, dB, dDone])
      assert.deepEqual(await ids('', crew2), [dOther])
      const res = await get('', crew)
      assert.equal(res.headers.get('cache-control'), 'no-store')
      const [a, b] = (await res.json()).items
      assert.deepEqual(Object.keys(a).sort(), ['destination', 'eta', 'id', 'job', 'origin', 'state'])
      assert.deepEqual(
        [a.job, a.origin, a.destination, a.state],
        [jA.id, 'Depot', 'Workshop 7', 'accepted'],
      )
      assert.equal(Date.parse(a.eta), eta.getTime())
      assert.deepEqual(Object.keys(b).sort(), ['id', 'job', 'origin', 'state'])
      assert.equal((await get('', other)).status, 403)
      const p1 = await (await get('?limit=2', crew)).json()
      assert.deepEqual(
        p1.items.map((i) => i.id),
        [dA, dB],
      )
      assert.ok(p1.next_cursor)
      const p2 = await (await get(`?limit=2&cursor=${encodeURIComponent(p1.next_cursor)}`, crew)).json()
      assert.deepEqual(
        p2.items.map((i) => i.id),
        [dDone],
      )
      assert.equal(p2.next_cursor, undefined)
      const after = encodeURIComponent(new Date(Date.now() + 60000).toISOString())
      assert.deepEqual(await ids(`?updated_after=${after}`, crew), [])
      for (const bad of ['?limit=0', '?cursor=zzz', '?state=x'])
        assert.equal((await get(bad, crew)).status, 400, bad)

      // The brief, for a live assignment only.
      const br = await get(`/${dA}/brief`, crew)
      assert.equal(br.status, 200)
      assert.equal(br.headers.get('cache-control'), 'no-store')
      const brief = await br.json()
      assert.deepEqual(Object.keys(brief).sort(), [
        'checklist_ids',
        'contact',
        'hazard',
        'issue',
        'job',
        'phone',
        'vehicle',
      ])
      assert.deepEqual(
        [brief.job, brief.contact, brief.phone, brief.issue, brief.hazard],
        [jA.id, 'Mona', '+201000000003', 'Brakes squeal', true],
      )
      assert.deepEqual(brief.checklist_ids.sort(), [c1, c2].sort())
      assert.deepEqual(Object.keys(brief.vehicle).sort(), ['make', 'model', 'model_year', 'plate'])
      assert.deepEqual(
        [brief.vehicle.make, brief.vehicle.model, brief.vehicle.plate],
        [make, model, 'P'],
      )
      const bb = await (await get(`/${dB}/brief`, crew)).json()
      assert.deepEqual([bb.hazard, bb.checklist_ids], [false, []])
      await refuse2(await get(`/${dDone}/brief`, crew), 404, 'NOT_FOUND')
      await refuse2(await get(`/${dOther}/brief`, crew), 404, 'NOT_FOUND')
      await refuse2(await get(`/${dA}/brief`, crew2), 404, 'NOT_FOUND')
      await refuse2(await get(`/${randomUUID()}/brief`, crew), 404, 'NOT_FOUND')
      assert.equal((await get('/nope/brief', crew)).status, 400)

      // The work: authorized or in progress, without commercial internals.
      const wk = await get(`/${dA}/work`, crew)
      assert.equal(wk.status, 200)
      const work1 = await wk.json()
      assert.deepEqual(
        work1.items.map((i) => i.id),
        [w1, w2],
      )
      assert.deepEqual(Object.keys(work1.items[0]).sort(), ['due', 'id', 'item', 'scope', 'state'])
      assert.deepEqual(Object.keys(work1.items[1]).sort(), ['id', 'item', 'scope', 'state'])
      assert.deepEqual([work1.items[0].state, work1.items[1].state], ['authorized', 'in_progress'])
      assert.equal(Date.parse(work1.items[0].due), eta.getTime())
      assert.deepEqual(await ids(`/${dB}/work`, crew), [])
      const wp1 = await (await get(`/${dA}/work?limit=1`, crew)).json()
      assert.deepEqual(
        wp1.items.map((i) => i.id),
        [w1],
      )
      assert.ok(wp1.next_cursor)
      const wp2 = await (
        await get(`/${dA}/work?limit=1&cursor=${encodeURIComponent(wp1.next_cursor)}`, crew)
      ).json()
      assert.deepEqual(
        wp2.items.map((i) => i.id),
        [w2],
      )
      assert.equal(wp2.next_cursor, undefined)
      assert.equal(
        (await get(`/${dB}/work?cursor=${encodeURIComponent(wp1.next_cursor)}`, crew)).status,
        400,
      )
      assert.deepEqual(await ids(`/${dA}/work?updated_after=${after}`, crew), [])
      await refuse2(await get(`/${dDone}/work`, crew), 404, 'NOT_FOUND')
      await refuse2(await get(`/${dA}/work`, crew2), 404, 'NOT_FOUND')
      await refuse2(await get(`/${randomUUID()}/work`, crew), 404, 'NOT_FOUND')
      assert.equal((await get('/nope/work', crew)).status, 400)
      assert.equal((await get(`/${dA}/work?limit=0`, crew)).status, 400)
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
