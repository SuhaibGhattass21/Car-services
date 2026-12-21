require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'delays: Operations documents what held a job up, within its reach',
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
          ['post_delays', 'organization'],
          ['get_delays', 'organization'],
          ['get_delays_id', 'organization'],
        ]),
        dep = await account('staff', [
          ['post_delays', 'department'],
          ['get_delays', 'department'],
          ['get_delays_id', 'department'],
        ]),
        mine = await account('staff', [
          ['post_delays', 'own'],
          ['get_delays', 'own'],
          ['get_delays_id', 'own'],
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
      const ops = all
      const delayUrl = url.replace('/requests', '/delays')
      const post = (b, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(delayUrl, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
          },
          body: JSON.stringify(b),
        })
      }
      const get = (path, u) =>
        fetch(delayUrl + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
      const delaysOf = async (jobId) =>
        (await q.query('select * from delay where job=$1 order by created_at', [jobId])).rows
      const dist = randomUUID()
      await q.query(`insert into district(id,code,name,boundary,active) values($1,$2,'D','{}',true)`, [
        dist,
        'dc' + tag,
      ])
      const team = randomUUID()
      await q.query(
        `insert into team(id,district,name,skills,status) values($1,$2,$3,'[]','available')`,
        [team, dist, 'tm' + tag],
      )
      const dispatchFor = async (jobId) => {
        const id = randomUUID()
        await q.query(
          `insert into dispatch(id,job,team,district,origin,readiness,assigned,state) values($1,$2,$3,$4,'o','{}',now(),'accepted')`,
          [id, jobId, team, dist],
        )
        return id
      }
      const when = (mins) => new Date(Date.now() - mins * 60000).toISOString()
      const good = (j, o = {}) => ({
        job: j.id,
        source: 'provider',
        starts: when(90),
        reason: 'Tow late',
        ...o,
      })

      const jA = await job(),
        jB = await job(),
        jMine = await job({ coordinator: mine.id })
      const dA = await dispatchFor(jA.id),
        dB = await dispatchFor(jB.id)

      // Who may call.
      assert.equal((await post(good(jA))).status, 401)
      for (const u of [nobody, owner]) assert.equal((await post(good(jA), u)).status, 403)
      assert.equal((await get('')).status, 401)
      for (const u of [nobody, owner]) {
        assert.equal((await get('', u)).status, 403)
        assert.equal((await get('/' + randomUUID(), u)).status, 403)
      }

      // Invalid input.
      for (const b of [
        {},
        good(jA, { source: 'weather' }),
        good(jA, { reason: '  ' }),
        good(jA, { starts: 'yesterday' }),
        good(jA, { job: 'nope' }),
        good(jA, { dispatch: 'nope' }),
        good(jA, { ends: when(120) }),
        good(jA, { extra: 1 }),
      ])
        assert.equal((await post(b, all)).status, 400, JSON.stringify(b))
      assert.equal((await post(good(jA), all, { nokey: true })).status, 400)
      assert.equal((await delaysOf(jA.id)).length, 0)

      // An open delay.
      const key = randomUUID()
      const sent = good(jA)
      const r1 = await post(sent, all, { key })
      assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
      assert.equal(r1.headers.get('etag'), '"1"')
      const rec = await r1.json()
      assert.deepEqual([rec.version, rec.state, rec.related], [1, 'open', [jA.id]])
      const [d1] = await delaysOf(jA.id)
      assert.deepEqual(
        [d1.id, d1.job, d1.dispatch, d1.source, d1.ends, d1.reason],
        [rec.id, jA.id, null, 'provider', null, 'Tow late'],
      )
      const audit = (
        await q.query(
          `select actor, reason from audit_event where target=$1 and action='delay_create'`,
          [rec.id],
        )
      ).rows
      assert.deepEqual(audit, [{ actor: all.p, reason: 'Tow late' }])

      // The same key repeats the receipt and writes nothing more.
      const again = await post(sent, all, { key })
      assert.equal(again.status, 200)
      assert.equal((await again.json()).id, rec.id)
      assert.equal((await delaysOf(jA.id)).length, 1)
      const clash = await post({ ...sent, reason: 'Different' }, all, { key })
      assert.deepEqual([clash.status, (await clash.json()).code], [409, 'IDEMPOTENCY_CONFLICT'])

      // A closed delay, tied to the job's own dispatch.
      const r2 = await post(good(jA, { dispatch: dA, ends: when(30), source: 'customer' }), all)
      assert.equal(r2.status, 200, JSON.stringify(await r2.clone().json()))
      const rec2 = await r2.json()
      assert.deepEqual([rec2.state, rec2.related], ['closed', [jA.id, dA]])

      // Refusals.
      const refuse2 = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      await refuse2(await post(good(jA, { dispatch: dB }), all), 422, 'INVALID_DISPATCH')
      await refuse2(await post(good(jA, { dispatch: randomUUID() }), all), 422, 'INVALID_DISPATCH')
      await refuse2(
        await post(good(jA, { starts: new Date(Date.now() + 3600000).toISOString() }), all),
        422,
        'INVALID_PERIOD',
      )
      await refuse2(
        await post(good(jA, { ends: new Date(Date.now() + 3600000).toISOString() }), all),
        422,
        'INVALID_PERIOD',
      )
      await refuse2(await post(good({ id: randomUUID() }), all), 404, 'NOT_FOUND')
      const jDone = await job({ state: 'closed' })
      await refuse2(await post(good(jDone), all), 409, 'JOB_CLOSED')
      assert.equal((await delaysOf(jA.id)).length, 2)

      // Reach follows the job.
      await refuse2(await post(good(jA), mine), 404, 'NOT_FOUND')
      assert.equal((await post(good(jMine), mine)).status, 200)
      await refuse2(await post(good(jB), dep), 404, 'NOT_FOUND')
      const t = randomUUID()
      L.tasks.push(t)
      await q.query(
        `insert into task(id,department,role,job,kind,target_type,target,state) values($1,$2,$3,$4,'k','t',$5,'queued')`,
        [t, dept, roles[0], jB.id, randomUUID()],
      )
      assert.equal((await post(good(jB), dep)).status, 200)

      // Reads.
      const one = await get('/' + rec.id, all)
      assert.equal(one.status, 200)
      assert.equal(one.headers.get('etag'), '"1"')
      assert.equal(one.headers.get('cache-control'), 'no-store')
      const shown = await one.json()
      assert.deepEqual(Object.keys(shown).sort(), [
        'created_at',
        'id',
        'job',
        'reason',
        'source',
        'starts',
        'updated_at',
        'version',
      ])
      assert.equal(Date.parse(shown.starts), d1.starts.getTime())
      assert.equal((await get('/' + rec2.id, all)).status, 200)
      const shown2 = await (await get('/' + rec2.id, all)).json()
      assert.deepEqual([shown2.dispatch, typeof shown2.ends], [dA, 'string'])
      assert.equal((await get('/nope', all)).status, 400)
      assert.equal((await get('/' + randomUUID(), all)).status, 404)
      assert.equal((await get('/' + rec.id, mine)).status, 404)
      assert.equal((await get('/' + rec.id, dep)).status, 404)
      for (const b of ['?limit=0', '?job=nope', '?dispatch=nope', '?cursor=zzz', '?unknown=1'])
        assert.equal((await get(b, all)).status, 400, b)

      const byJob = await (await get(`?job=${jA.id}`, all)).json()
      assert.deepEqual(
        byJob.items.map((i) => i.id),
        [rec.id, rec2.id],
      )
      const byDispatch = await (await get(`?dispatch=${dA}`, all)).json()
      assert.deepEqual(
        byDispatch.items.map((i) => i.id),
        [rec2.id],
      )
      assert.deepEqual((await (await get(`?job=${jA.id}`, mine)).json()).items, [])
      const mineOnly = await (await get(`?job=${jMine.id}`, mine)).json()
      assert.equal(mineOnly.items.length, 1)
      const p1 = await (await get(`?job=${jA.id}&limit=1`, all)).json()
      assert.deepEqual(
        p1.items.map((i) => i.id),
        [rec.id],
      )
      assert.ok(p1.next_cursor)
      const p2 = await (
        await get(`?job=${jA.id}&limit=1&cursor=${encodeURIComponent(p1.next_cursor)}`, all)
      ).json()
      assert.deepEqual(
        p2.items.map((i) => i.id),
        [rec2.id],
      )
      assert.equal(p2.next_cursor, undefined)
      assert.equal(
        (await get(`?job=${jB.id}&cursor=${encodeURIComponent(p1.next_cursor)}`, all)).status,
        400,
      )
      const after = new Date(Date.now() + 60000).toISOString()
      assert.deepEqual((await (await get(`?job=${jA.id}&updated_after=${after}`, all)).json()).items, [])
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
      await run(`delete from delay where job in ${jobs}`, [L.vehicles])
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
