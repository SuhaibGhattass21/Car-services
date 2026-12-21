require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'districts: SA defines districts, Operations finds the teams free to go',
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
      const sa = await account('staff', [
          ['post_districts', 'organization'],
          ['get_districts', 'organization'],
          ['get_districts_id', 'organization'],
        ]),
        all = await account('staff', [
          ['get_districts', 'organization'],
          ['get_districts_id', 'organization'],
          ['get_districts_id_eligible', 'organization'],
        ]),
        mine = await account('staff', [['get_districts_id_eligible', 'own']]),
        fleet = await account('staff', [['get_districts_id_eligible', 'organization']]),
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
      const dist = randomUUID(),
        distB = randomUUID()
      for (const [id, c] of [
        [dist, 'a'],
        [distB, 'b'],
      ])
        await q.query(`insert into district(id,code,name,boundary,active) values($1,$2,'D','{}',true)`, [
          id,
          'dc' + tag + c,
        ])
      const base = url.replace('/requests', '/districts')
      const post = (b, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(base, {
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
        fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
      const refuse2 = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const ring = [
        [29.8, 31.1],
        [30.0, 31.1],
        [30.0, 31.3],
        [29.8, 31.3],
        [29.8, 31.1],
      ]
      const area = (coordinates = [ring]) => ({ type: 'Polygon', coordinates })
      let n = 0
      const good = (o = {}) => ({
        code: 'dc' + tag + 'n' + ++n,
        name: 'North',
        boundary: area(),
        active: true,
        ...o,
      })

      // Who may call.
      assert.equal((await post(good())).status, 401)
      assert.equal((await get('')).status, 401)
      for (const u of [nobody, owner, ops, fleet]) assert.equal((await post(good(), u)).status, 403)
      for (const u of [nobody, owner, fleet]) {
        assert.equal((await get('', u)).status, 403)
        assert.equal((await get('/' + randomUUID(), u)).status, 403)
      }

      // Invalid input.
      for (const b of [
        {},
        good({ code: ' ' }),
        good({ name: '' }),
        good({ active: 'yes' }),
        good({ extra: 1 }),
        good({ boundary: { type: 'Point', coordinates: [30, 31] } }),
        good({ boundary: area([ring.slice(0, 3)]) }),
        good({ boundary: area([ring.slice(0, 4)]) }),
        good({ boundary: area([[...ring.slice(0, 4), [181, 31.1]]]) }),
        good({ boundary: area([[...ring.slice(0, 4), [29.8, 91]]]) }),
        good({ boundary: area([]) }),
        good({ boundary: { ...area(), extra: 1 } }),
        good({ boundary: 'Alexandria' }),
      ])
        assert.equal((await post(b, sa)).status, 400, JSON.stringify(b))
      assert.equal((await post(good(), sa, { nokey: true })).status, 400)
      assert.equal(
        (
          await q.query(`select 1 from district where code like $1 and code like '%n%'`, [
            'dc' + tag + 'n%',
          ])
        ).rowCount,
        0,
      )

      // Create.
      const key = randomUUID()
      const sent = good()
      const r1 = await post(sent, sa, { key })
      assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
      assert.equal(r1.headers.get('etag'), '"1"')
      const rec = await r1.json()
      assert.deepEqual([rec.version, rec.state], [1, 'active'])
      const row1 = (await q.query('select * from district where id=$1', [rec.id])).rows[0]
      assert.deepEqual(
        [row1.code, row1.name, row1.boundary, row1.active],
        [sent.code, 'North', sent.boundary, true],
      )
      const audited = (
        await q.query(`select actor from audit_event where target=$1 and action='district_create'`, [
          rec.id,
        ])
      ).rows
      assert.deepEqual(audited, [{ actor: sa.p }])
      const again = await post(sent, sa, { key })
      assert.equal(again.status, 200)
      assert.equal((await again.json()).id, rec.id)
      assert.equal((await post({ ...sent, name: 'Other' }, sa, { key })).status, 409)
      await refuse2(await post(sent, sa), 409, 'DUPLICATE_CODE')
      const off = await post(good({ active: false, name: 'Dormant' }), sa)
      assert.equal(off.status, 200)
      const recOff = await off.json()
      assert.equal(recOff.state, 'inactive')

      // Reads, by SA and Operations alike.
      for (const u of [sa, ops]) {
        const one = await get('/' + rec.id, u)
        assert.equal(one.status, 200)
        assert.equal(one.headers.get('etag'), '"1"')
        assert.equal(one.headers.get('cache-control'), 'no-store')
        const shown = await one.json()
        assert.deepEqual(Object.keys(shown).sort(), [
          'active',
          'boundary',
          'code',
          'created_at',
          'id',
          'name',
          'updated_at',
          'version',
        ])
        assert.deepEqual([shown.code, shown.boundary, shown.active], [sent.code, sent.boundary, true])
      }
      assert.equal((await get('/nope', sa)).status, 400)
      assert.equal((await get('/' + randomUUID(), sa)).status, 404)
      for (const b of ['?limit=0', '?cursor=zzz', '?code=x'])
        assert.equal((await get(b, sa)).status, 400, b)
      const since = encodeURIComponent(new Date(Date.now() - 600000).toISOString())
      const listed = await (await get(`?updated_after=${since}&limit=100`, ops)).json()
      assert.ok([rec.id, recOff.id, dist].every((i) => listed.items.some((x) => x.id === i)))
      const p1 = await (await get(`?updated_after=${since}&limit=1`, sa)).json()
      assert.equal(p1.items.length, 1)
      assert.ok(p1.next_cursor)
      const p2 = await (
        await get(`?updated_after=${since}&limit=1&cursor=${encodeURIComponent(p1.next_cursor)}`, sa)
      ).json()
      assert.equal(p2.items.length, 1)
      assert.notEqual(p2.items[0].id, p1.items[0].id)

      // Eligible teams: same district, available, with someone on shift.
      const teamOf = async (district, status = 'available', name = 'tm') => {
        const id = randomUUID()
        await q.query(`insert into team(id,district,name,skills,status) values($1,$2,$3,$4::jsonb,$5)`, [
          id,
          district,
          name + tag,
          JSON.stringify(['tow', 'brakes']),
          status,
        ])
        return id
      }
      const crewFor = async (team, shiftOn = true) => {
        const s = await account('staff')
        await q.query(
          `insert into team_member(id,team,staff,starts) values($1,$2,$3,now()-interval '1 day')`,
          [randomUUID(), team, s.id],
        )
        if (shiftOn)
          await q.query(
            `insert into shift(id,staff,starts,ends,state) values($1,$2,now()-interval '1 hour',now()+interval '4 hours','planned')`,
            [randomUUID(), s.id],
          )
      }
      const tOk = await teamOf(dist),
        tOk2 = await teamOf(dist),
        tIdle = await teamOf(dist),
        tBusy = await teamOf(dist, 'busy'),
        tEmpty = await teamOf(dist),
        tOther = await teamOf(distB)
      await crewFor(tOk)
      await crewFor(tOk2)
      await crewFor(tIdle, false)
      await crewFor(tBusy)
      await crewFor(tOther)
      const inside = await job(),
        outside = await job(),
        nowhere = await job(),
        mineJob = await job({ coordinator: mine.id })
      await q.query(`update request set district=$1 where id=any($2)`, [dist, [inside.req, mineJob.req]])
      await q.query(`update request set district=$1 where id=$2`, [distB, outside.req])
      const eligible = (d, j, u, extra = '') => get(`/${d}/eligible?job=${j}${extra}`, u)
      const ids = async (d, j, u, extra) =>
        (await (await eligible(d, j, u, extra)).json()).items.map((i) => i.id)

      assert.equal((await get(`/${dist}/eligible?job=${inside.id}`)).status, 401)
      for (const u of [nobody, owner]) assert.equal((await eligible(dist, inside.id, u)).status, 403)
      assert.deepEqual((await ids(dist, inside.id, ops)).sort(), [tOk, tOk2].sort())
      assert.deepEqual((await ids(dist, inside.id, fleet)).sort(), [tOk, tOk2].sort())
      const res = await eligible(dist, inside.id, ops)
      assert.equal(res.headers.get('cache-control'), 'no-store')
      const item = (await res.json()).items.find((i) => i.id === tOk)
      assert.deepEqual(item, {
        id: tOk,
        name: 'tm' + tag,
        skills: ['tow', 'brakes'],
        status: 'available',
      })
      assert.deepEqual(await ids(distB, outside.id, ops), [tOther])

      // Refusals.
      await refuse2(await eligible(distB, inside.id, ops), 422, 'CROSS_DISTRICT')
      await refuse2(await eligible(dist, outside.id, ops), 422, 'CROSS_DISTRICT')
      await refuse2(await eligible(dist, nowhere.id, ops), 409, 'NO_DISTRICT')
      await refuse2(await eligible(randomUUID(), inside.id, ops), 404, 'NOT_FOUND')
      await refuse2(await eligible(dist, randomUUID(), ops), 404, 'NOT_FOUND')
      await refuse2(await eligible(recOff.id, inside.id, ops), 422, 'CROSS_DISTRICT')
      for (const p of [
        `/${dist}/eligible`,
        `/${dist}/eligible?job=nope`,
        `/nope/eligible?job=${inside.id}`,
      ])
        assert.equal((await get(p, ops)).status, 400, p)
      assert.equal((await eligible(dist, inside.id, ops, '&limit=0')).status, 400)
      assert.equal((await eligible(dist, inside.id, ops, '&unknown=1')).status, 400)

      // Reach follows the job.
      await refuse2(await eligible(dist, inside.id, mine), 404, 'NOT_FOUND')
      assert.deepEqual((await ids(dist, mineJob.id, mine)).sort(), [tOk, tOk2].sort())

      // Paging.
      const e1 = await (await eligible(dist, inside.id, ops, '&limit=1')).json()
      assert.equal(e1.items.length, 1)
      assert.ok(e1.next_cursor)
      const e2 = await (
        await eligible(dist, inside.id, ops, `&limit=1&cursor=${encodeURIComponent(e1.next_cursor)}`)
      ).json()
      assert.equal(e2.items.length, 1)
      assert.equal(e2.next_cursor, undefined)
      assert.deepEqual([e1.items[0].id, e2.items[0].id].sort(), [tOk, tOk2].sort())
      assert.equal(
        (await eligible(dist, mineJob.id, ops, `&cursor=${encodeURIComponent(e1.next_cursor)}`)).status,
        400,
      )
      assert.equal((await get(`?cursor=${encodeURIComponent(e1.next_cursor)}`, sa)).status, 400)
      const after = encodeURIComponent(new Date(Date.now() + 60000).toISOString())
      assert.deepEqual(await ids(dist, inside.id, ops, `&updated_after=${after}`), [])
      assert.ok(tIdle && tBusy && tEmpty)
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
