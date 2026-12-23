require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'release exceptions: disclose to the owner, who accepts or declines',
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
          ['get_release_exceptions', 'organization'],
          ['get_release_exceptions_id', 'organization'],
        ]),
        lim = await account('staff', [
          ['get_release_exceptions', 'assigned'],
          ['get_release_exceptions_id', 'assigned'],
        ]),
        nobody = await account('staff'),
        cust = await account('customer'),
        cust2 = await account('customer')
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
      const base = url.replace('/requests', '/release-exceptions')
      const call = (method, path, b, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(base + path, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(method === 'POST' && !o.nokey ? { 'idempotency-key': key } : {}),
          },
          body: b === undefined ? undefined : JSON.stringify(b),
        })
      }
      const refuse2 = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const g = (r) => r.json()
      const J = await job({ coordinator: lim.id }),
        JB = await job({ coordinator: nobody.id })
      // A disclosure on the conditional report of its own completed work order.
      const disclosure = async (job, owner, state = 'pending', o = {}) => {
        const w = await work(job, 'completed', [['conditional', o.critical ?? false, o.ago ?? 5]])
        const report = (await q.query('select id from qc_report where work=$1', [w])).rows[0].id
        const id = randomUUID()
        await q.query(
          `insert into release_exception(id,report,findings,owner,state,accepted,created_at,updated_at)
 values($1,$2,$3,$4,$5,$6,now()-($7::int*interval '1 minute'),now()-($7::int*interval '1 minute'))`,
          [
            id,
            report,
            o.findings ?? 'Minor scratch',
            owner.id,
            state,
            state === 'accepted' ? new Date() : null,
            o.ago ?? 5,
          ],
        )
        return { id, report, w }
      }
      const e1 = await disclosure(J, cust, 'pending', { ago: 50 }),
        e2 = await disclosure(J, cust, 'accepted', { ago: 40 }),
        e3 = await disclosure(J, cust2, 'declined', { ago: 30 }),
        eB = await disclosure(JB, cust, 'pending', { ago: 20 })
      const rowOf = async (id) =>
        (await q.query('select * from release_exception where id=$1', [id])).rows[0]

      // ---- Staff reads
      const ids = async (qs, u = ops) =>
        (await g(await call('GET', qs, undefined, u))).items
          .map((x) => x.id)
          .filter((x) => [e1.id, e2.id, e3.id, eB.id].includes(x))
      assert.equal((await call('GET', '', undefined, null)).status, 401)
      for (const u of [nobody, cust]) assert.equal((await call('GET', '', undefined, u)).status, 403)
      for (const qs of ['?limit=0', '?report=x', '?owner=1', '?state=gone', '?x=1', '?cursor=zz'])
        assert.equal((await call('GET', qs, undefined, ops)).status, 400, qs)
      assert.deepEqual(await ids(''), [e1.id, e2.id, e3.id, eB.id])
      assert.deepEqual(await ids('?report=' + e1.report), [e1.id])
      assert.deepEqual(await ids('?owner=' + cust.id), [e1.id, e2.id, eB.id])
      assert.deepEqual(await ids('?owner=' + cust2.id), [e3.id])
      assert.deepEqual(await ids('?state=pending'), [e1.id, eB.id])
      assert.deepEqual(await ids(`?state=pending&owner=${cust.id}&report=${eB.report}`), [eB.id])
      assert.deepEqual(await ids('', lim), [e1.id, e2.id, e3.id])
      assert.deepEqual(await ids('?report=' + eB.report, lim), [])
      const p1 = await g(await call('GET', '?owner=' + cust.id + '&limit=2', undefined, ops))
      assert.deepEqual(
        p1.items.map((x) => x.id),
        [e1.id, e2.id],
      )
      const p2 = await g(
        await call('GET', `?owner=${cust.id}&limit=2&cursor=${p1.next_cursor}`, undefined, ops),
      )
      assert.deepEqual([p2.items.map((x) => x.id), p2.next_cursor], [[eB.id], undefined])
      assert.equal(
        (await call('GET', `?state=pending&cursor=${p1.next_cursor}`, undefined, ops)).status,
        400,
      )
      const one = await call('GET', '/' + e2.id, undefined, lim)
      assert.equal(one.headers.get('etag'), '"1"')
      const o2 = await g(one)
      assert.deepEqual(
        [o2.id, o2.version, o2.report, o2.findings, o2.owner, o2.state],
        [e2.id, 1, e2.report, 'Minor scratch', cust.id, 'accepted'],
      )
      assert.ok(o2.accepted && o2.created_at && o2.updated_at)
      assert.equal((await g(await call('GET', '/' + e1.id, undefined, ops))).accepted, undefined)
      assert.equal((await call('GET', '/' + eB.id, undefined, lim)).status, 404)
      assert.equal((await call('GET', '/' + randomUUID(), undefined, ops)).status, 404)
      assert.equal((await call('GET', '/nope', undefined, ops)).status, 400)
      assert.equal((await call('GET', '/' + e1.id, undefined, cust)).status, 403)

      // ---- The owner's summary
      const sm = await call('GET', `/${e1.id}/summary`, undefined, cust)
      assert.equal(sm.status, 200)
      assert.equal(sm.headers.get('etag'), '"1"')
      assert.deepEqual(await g(sm), { id: e1.id, findings: 'Minor scratch', state: 'pending' })
      assert.equal((await g(await call('GET', `/${e3.id}/summary`, undefined, cust2))).state, 'declined')
      assert.equal((await call('GET', `/${e1.id}/summary`, undefined, null)).status, 401)
      assert.equal((await call('GET', `/${e1.id}/summary`, undefined, ops)).status, 403)
      await refuse2(await call('GET', `/${e1.id}/summary`, undefined, cust2), 404, 'NOT_FOUND')
      await refuse2(await call('GET', `/${randomUUID()}/summary`, undefined, cust), 404, 'NOT_FOUND')
      assert.equal((await call('GET', '/nope/summary', undefined, cust)).status, 400)

      // ---- Responding
      const respond = (id, b, u = cust, o = {}) => call('POST', `/${id}/respond`, b, u, o)
      for (const bad of [
        undefined,
        {},
        { decision: 'maybe' },
        { decision: 'accept', x: 1 },
        [],
        { decision: 1 },
      ])
        assert.equal((await respond(e1.id, bad)).status, 400, JSON.stringify(bad))
      assert.equal((await respond(e1.id, { decision: 'accept' }, cust, { nokey: true })).status, 400)
      assert.equal((await respond('nope', { decision: 'accept' })).status, 400)
      assert.equal((await respond(e1.id, { decision: 'accept' }, null)).status, 401)
      for (const u of [ops, nobody])
        assert.equal((await respond(e1.id, { decision: 'accept' }, u)).status, 403)
      await refuse2(await respond(e1.id, { decision: 'accept' }, cust2), 404, 'NOT_FOUND')
      await refuse2(await respond(randomUUID(), { decision: 'accept' }), 404, 'NOT_FOUND')
      assert.equal((await rowOf(e1.id)).state, 'pending')
      // Accepting
      const key = randomUUID()
      const r1 = await respond(e1.id, { decision: 'accept' }, cust, { key })
      assert.equal(r1.headers.get('etag'), '"2"')
      const a = await g(r1)
      assert.deepEqual([a.id, a.version, a.state, a.related], [e1.id, 2, 'accepted', [e1.report]])
      assert.deepEqual(await g(await respond(e1.id, { decision: 'accept' }, cust, { key })), a)
      await refuse2(
        await respond(e1.id, { decision: 'decline' }, cust, { key }),
        409,
        'IDEMPOTENCY_CONFLICT',
      )
      const ra = await rowOf(e1.id)
      assert.deepEqual([ra.state, ra.version], ['accepted', 2])
      assert.ok(ra.accepted)
      for (const decision of ['accept', 'decline'])
        await refuse2(await respond(e1.id, { decision }), 409, 'ALREADY_ANSWERED')
      assert.equal((await g(await call('GET', `/${e1.id}/summary`, undefined, cust))).state, 'accepted')
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where action='release_exception_respond' and target=$1`,
            [e1.id],
          )
        ).rows[0].n,
        1,
      )
      // Declining, and a disclosure whose report changed meanwhile.
      const d1 = await disclosure(J, cust),
        d2 = await disclosure(J, cust),
        d3 = await disclosure(J, cust),
        d4 = await disclosure(J, cust)
      const dd = await g(await respond(d1.id, { decision: 'decline' }))
      assert.deepEqual([dd.version, dd.state], [2, 'declined'])
      const rd = await rowOf(d1.id)
      assert.deepEqual([rd.state, rd.accepted], ['declined', null])
      await q.query(`update qc_report set result='fail' where id=$1`, [d2.report])
      await refuse2(await respond(d2.id, { decision: 'accept' }), 409, 'DISCLOSURE_CHANGED')
      assert.equal((await rowOf(d2.id)).state, 'pending')
      assert.equal((await g(await respond(d2.id, { decision: 'decline' }))).state, 'declined')
      await q.query(`update qc_report set critical=true where id=$1`, [d3.report])
      await refuse2(await respond(d3.id, { decision: 'accept' }), 409, 'DISCLOSURE_CHANGED')
      await q.query(
        `insert into work_order(id,ref,job,item,correction_of,failed_qc,scope,state) values($1,$2,$3,$4,$5,$6,'s','pending')`,
        [
          randomUUID(),
          'W' + randomUUID().slice(0, 12),
          J.id,
          (await q.query('select item from work_order where id=$1', [d4.w])).rows[0].item,
          d4.w,
          d4.report,
        ],
      )
      await refuse2(await respond(d4.id, { decision: 'accept' }), 409, 'DISCLOSURE_CHANGED')
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from task where job=any($1)', [L.jobs])
      await run('delete from release_exception where report=any($1)', [L.qcs])
      await run('delete from work_order where failed_qc=any($1)', [L.qcs])
      await run('delete from qc_item where report=any($1)', [L.qcs])
      await run('delete from question where template=any($1)', [L.templates])
      await run('delete from release_exception where report=any($1)', [L.qcs])
      await run('delete from invoice where job=any($1)', [L.jobs])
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
