require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'field reports: inspectors file findings, Operations decides on towing',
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
      const eng = await account('staff', [
          ['post_field_reports', 'own'],
          ['get_field_reports', 'own'],
          ['get_field_reports_id', 'own'],
        ]),
        tech = await account('staff', [
          ['post_field_reports', 'own'],
          ['get_field_reports', 'own'],
          ['get_field_reports_id', 'own'],
        ]),
        drv = await account('staff', [
          ['post_field_reports', 'own'],
          ['get_field_reports', 'own'],
          ['get_field_reports_id', 'own'],
        ]),
        stranger = await account('staff', [
          ['post_field_reports', 'own'],
          ['get_field_reports', 'own'],
          ['get_field_reports_id', 'own'],
        ]),
        viewer = await account('staff', [
          ['get_field_reports', 'organization'],
          ['get_field_reports_id', 'organization'],
        ]),
        deciders = await account('staff', [['post_field_reports_id_tow_decision', 'organization']]),
        narrow = await account('staff', [['post_field_reports_id_tow_decision', 'own']]),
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

      const ops = deciders
      const base = url.replace('/requests', '/field-reports')
      const send = (path, method, b, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(base + path, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
            ...(o.match ? { 'if-match': `"${o.match}"` } : {}),
          },
          body: JSON.stringify(b),
        })
      }
      const post = (b, u, o) => send('', 'POST', b, u, o)
      const decide = (id, b, u, o = {}) => send(`/${id}/tow-decision`, 'POST', b, u, { match: 1, ...o })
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
          `insert into dispatch(id,job,team,district,engineer,technician,driver,origin,readiness,assigned,state)
 values($1,$2,$3,$4,$5,$6,$7,'Depot','{}',now()-interval '2 hours',$8)`,
          [id, jobId, team, dist, o.engineer ?? null, o.technician ?? null, o.driver ?? null, o.state],
        )
        return id
      }
      const jA = await job(),
        jB = await job()
      const dA = await dispatchOf(jA.id, {
        engineer: eng.id,
        technician: tech.id,
        driver: drv.id,
        state: 'arrived',
      })
      const dNew = await dispatchOf(jA.id, { engineer: eng.id, state: 'assigned' })
      const dEnded = await dispatchOf(jA.id, { engineer: eng.id, state: 'completed' })
      const dB = await dispatchOf(jB.id, { engineer: stranger.id, state: 'accepted' })
      const wA = await work(jA, 'authorized'),
        wA2 = await work(jA, 'in_progress'),
        wPending = await work(jA, 'pending'),
        wB = await work(jB, 'authorized')
      const sample = (o = {}) => ({
        dispatch: dA,
        work: wA,
        symptoms: 'Grinding noise',
        findings: 'Worn pads',
        recommendation: 'repair',
        ...o,
      })

      // Who may call.
      assert.equal((await post(sample())).status, 401)
      assert.equal((await get('')).status, 401)
      for (const u of [nobody, owner, viewer]) assert.equal((await post(sample(), u)).status, 403)
      for (const u of [nobody, owner]) {
        assert.equal((await get('', u)).status, 403)
        assert.equal((await get('/' + randomUUID(), u)).status, 403)
        assert.equal((await decide(randomUUID(), { decision: 'approve', reason: 'ok' }, u)).status, 403)
      }
      assert.equal((await decide(randomUUID(), { decision: 'approve', reason: 'ok' }, eng)).status, 403)

      // Invalid input.
      for (const b of [
        {},
        sample({ recommendation: 'ignore' }),
        sample({ symptoms: ' ' }),
        sample({ findings: 5 }),
        sample({ estimate: -1 }),
        sample({ estimate: 1.5 }),
        sample({ estimate: '10' }),
        sample({ completed: 'noon' }),
        sample({ dispatch: 'nope' }),
        sample({ risks: '' }),
        sample({ extra: 1 }),
      ])
        assert.equal((await post(b, eng)).status, 400, JSON.stringify(b))
      assert.equal((await post(sample(), eng, { nokey: true })).status, 400)

      // Refusals.
      await refuse2(await post(sample({ dispatch: randomUUID() }), eng), 404, 'NOT_FOUND')
      await refuse2(await post(sample(), stranger), 404, 'NOT_FOUND')
      await refuse2(await post(sample(), drv), 403, 'NOT_INSPECTOR')
      await refuse2(await post(sample({ dispatch: dNew }), eng), 409, 'DISPATCH_NOT_ACTIVE')
      await refuse2(await post(sample({ dispatch: dEnded }), eng), 409, 'DISPATCH_NOT_ACTIVE')
      await refuse2(await post(sample({ work: wPending }), eng), 422, 'INVALID_WORK')
      await refuse2(await post(sample({ work: wB }), eng), 422, 'INVALID_WORK')
      await refuse2(await post(sample({ work: randomUUID() }), eng), 422, 'INVALID_WORK')
      await refuse2(
        await post(sample({ completed: new Date(Date.now() + 3600000).toISOString() }), eng),
        422,
        'INVALID_COMPLETED',
      )
      assert.equal((await q.query('select 1 from field_report where dispatch=$1', [dA])).rowCount, 0)

      // The engineer files a repair report.
      const key = randomUUID()
      const done = new Date(Date.now() - 600000).toISOString()
      const full = sample({ risks: 'Brake fade', estimate: 125000, tests: 'Road test', completed: done })
      const r1 = await post(full, eng, { key })
      assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
      assert.equal(r1.headers.get('etag'), '"1"')
      const rec = await r1.json()
      assert.deepEqual([rec.version, rec.state, rec.related], [1, 'submitted', [dA, wA]])
      const row1 = (await q.query('select * from field_report where id=$1', [rec.id])).rows[0]
      assert.deepEqual(
        [
          row1.author,
          row1.estimate,
          row1.recommendation,
          row1.risks,
          row1.tests,
          row1.completed.toISOString(),
        ],
        [eng.id, '125000', 'repair', 'Brake fade', 'Road test', done],
      )
      assert.deepEqual(
        (
          await q.query(
            `select actor from audit_event where target=$1 and action='field_report_create'`,
            [rec.id],
          )
        ).rows,
        [{ actor: eng.p }],
      )
      const again = await post(full, eng, { key })
      assert.equal((await again.json()).id, rec.id)
      assert.equal((await post({ ...full, findings: 'Other' }, eng, { key })).status, 409)
      assert.equal((await q.query('select 1 from field_report where dispatch=$1', [dA])).rowCount, 1)

      // The technician recommends towing; another report escalates.
      const tow1 = await (
        await post(sample({ recommendation: 'tow', work: wA2, findings: 'Seized caliper' }), tech)
      ).json()
      const tow2 = await (await post(sample({ recommendation: 'tow', findings: 'Leak' }), tech)).json()
      const esc = await (await post(sample({ recommendation: 'escalate' }), eng)).json()
      assert.equal(tow1.state, 'submitted')

      // Reads.
      const one = await get('/' + rec.id, eng)
      assert.equal(one.status, 200)
      assert.equal(one.headers.get('etag'), '"1"')
      assert.equal(one.headers.get('cache-control'), 'no-store')
      const shown = await one.json()
      assert.deepEqual(Object.keys(shown).sort(), [
        'author',
        'completed',
        'created_at',
        'dispatch',
        'estimate',
        'findings',
        'id',
        'recommendation',
        'risks',
        'symptoms',
        'tests',
        'updated_at',
        'version',
        'work',
      ])
      assert.deepEqual([shown.estimate, shown.author, shown.work], [125000, eng.id, wA])
      const bare = await (await get('/' + esc.id, tech)).json()
      assert.deepEqual(Object.keys(bare).sort(), [
        'author',
        'created_at',
        'dispatch',
        'findings',
        'id',
        'recommendation',
        'symptoms',
        'updated_at',
        'version',
        'work',
      ])
      for (const u of [tech, drv, viewer]) assert.equal((await get('/' + rec.id, u)).status, 200)
      await refuse2(await get('/' + rec.id, stranger), 404, 'NOT_FOUND')
      await refuse2(await get('/' + randomUUID(), eng), 404, 'NOT_FOUND')
      assert.equal((await get('/nope', eng)).status, 400)

      const ids = async (qs, u) => (await (await get(qs, u)).json()).items.map((i) => i.id)
      const mine = [rec.id, tow1.id, tow2.id, esc.id]
      assert.deepEqual(await ids(`?dispatch=${dA}`, eng), mine)
      assert.deepEqual(await ids(`?dispatch=${dA}`, drv), mine)
      assert.deepEqual(await ids(`?dispatch=${dA}`, viewer), mine)
      assert.deepEqual(await ids(`?dispatch=${dA}`, stranger), [])
      assert.deepEqual(await ids(`?dispatch=${dA}&author=${tech.id}`, eng), [tow1.id, tow2.id])
      assert.deepEqual(await ids(`?work=${wA2}`, eng), [tow1.id])
      assert.deepEqual(await ids(`?work=${wA2}&author=${eng.id}`, eng), [])
      const p1 = await (await get(`?dispatch=${dA}&limit=3`, eng)).json()
      assert.deepEqual(
        p1.items.map((i) => i.id),
        mine.slice(0, 3),
      )
      assert.ok(p1.next_cursor)
      const p2 = await (
        await get(`?dispatch=${dA}&limit=3&cursor=${encodeURIComponent(p1.next_cursor)}`, eng)
      ).json()
      assert.deepEqual(
        p2.items.map((i) => i.id),
        mine.slice(3),
      )
      assert.equal(p2.next_cursor, undefined)
      assert.equal(
        (await get(`?dispatch=${dB}&cursor=${encodeURIComponent(p1.next_cursor)}`, eng)).status,
        400,
      )
      const after = encodeURIComponent(new Date(Date.now() + 60000).toISOString())
      assert.deepEqual(await ids(`?dispatch=${dA}&updated_after=${after}`, eng), [])
      for (const b of ['?limit=0', '?dispatch=nope', '?author=nope', '?cursor=zzz', '?unknown=1'])
        assert.equal((await get(b, eng)).status, 400, b)

      // Tow decisions belong to Operations, once per report, on a tow recommendation.
      const yes = { decision: 'approve', reason: 'Seized brake, unsafe to drive' }
      for (const b of [
        {},
        { decision: 'maybe', reason: 'x' },
        { decision: 'approve' },
        { ...yes, extra: 1 },
        { ...yes, reason: ' ' },
      ])
        assert.equal((await decide(tow1.id, b, deciders)).status, 400, JSON.stringify(b))
      assert.equal((await decide(tow1.id, yes, deciders, { nokey: true })).status, 400)
      assert.equal((await decide(tow1.id, yes, deciders, { match: 0 })).status, 400)
      await refuse2(await decide(tow1.id, yes, deciders, { match: 9 }), 412, 'STALE_VERSION')
      await refuse2(await decide(rec.id, yes, deciders), 409, 'NOT_TOW_RECOMMENDATION')
      await refuse2(await decide(esc.id, yes, deciders), 409, 'NOT_TOW_RECOMMENDATION')
      await refuse2(await decide(tow1.id, yes, narrow), 404, 'NOT_FOUND')
      await refuse2(await decide(randomUUID(), yes, deciders), 404, 'NOT_FOUND')
      assert.equal((await get('/' + tow1.id, eng).then((r) => r.json())).version, 1)

      const dkey = randomUUID()
      const ok = await decide(tow1.id, yes, deciders, { key: dkey })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      assert.equal(ok.headers.get('etag'), '"2"')
      assert.deepEqual(
        [(await ok.json()).state, (await get('/' + tow1.id, eng).then((r) => r.json())).version],
        ['tow_approved', 2],
      )
      const replay = await decide(tow1.id, yes, deciders, { key: dkey })
      assert.equal(replay.status, 200)
      assert.equal((await replay.json()).version, 2)
      assert.equal(
        (await decide(tow1.id, { ...yes, reason: 'changed' }, deciders, { key: dkey })).status,
        409,
      )
      await refuse2(
        await decide(tow1.id, { decision: 'reject', reason: 'No' }, deciders, { match: 2 }),
        409,
        'DECISION_EXISTS',
      )
      const recorded = (
        await q.query(
          `select actor,reason,after_data from audit_event where target=$1 and action='field_report_tow_decision'`,
          [tow1.id],
        )
      ).rows
      assert.deepEqual(recorded, [
        { actor: deciders.p, reason: yes.reason, after_data: { decision: 'approve' } },
      ])
      const no = await decide(tow2.id, { decision: 'reject', reason: 'Repairable on site' }, deciders)
      assert.equal((await no.json()).state, 'tow_rejected')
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
      await run(
        `delete from field_report where dispatch in (select id from dispatch where job in ${jobs})`,
        [L.vehicles],
      )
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
