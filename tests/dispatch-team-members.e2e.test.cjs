require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('team members: Operations rosters staff onto teams', { timeout: 180000 }, async () => {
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
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      dept,
      tag,
    ])
    const ops = await account('staff', [
        ['post_team_members', 'organization'],
        ['get_team_members', 'organization'],
        ['get_team_members_id', 'organization'],
      ]),
      viewer = await account('staff', [
        ['post_team_members', 'own'],
        ['get_team_members', 'own'],
        ['get_team_members_id', 'own'],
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
        [id, 'J' + id.slice(0, 12), req, vehicle, o.coordinator ?? ops.id, custody, o.state ?? 'active'],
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

    const base = url.replace('/requests', '/team-members')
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
    const dist = randomUUID(),
      t1 = randomUUID(),
      t2 = randomUUID()
    await q.query(`insert into district(id,code,name,boundary,active) values($1,$2,'D','{}',true)`, [
      dist,
      'dc' + tag,
    ])
    for (const t of [t1, t2])
      await q.query(
        `insert into team(id,district,name,skills,status) values($1,$2,$3,'[]','available')`,
        [t, dist, 'tm' + tag],
      )
    const s1 = await account('staff'),
      s2 = await account('staff'),
      retired = await account('staff')
    await q.query(`update staff set active=false where id=$1`, [retired.id])
    const t0 = Date.now()
    const day = (n) => new Date(t0 + n * 86400000).toISOString()
    const member = (o = {}) => ({ team: t1, staff: s1.id, starts: day(-30), ends: day(-20), ...o })

    // Who may call.
    assert.equal((await post(member())).status, 401)
    assert.equal((await get('')).status, 401)
    for (const u of [nobody, owner]) {
      assert.equal((await post(member(), u)).status, 403)
      assert.equal((await get('', u)).status, 403)
      assert.equal((await get('/' + randomUUID(), u)).status, 403)
    }

    // Invalid input.
    for (const b of [
      {},
      member({ team: 'nope' }),
      member({ staff: 'nope' }),
      member({ starts: 'soon' }),
      member({ ends: 'later' }),
      member({ ends: day(-30) }),
      member({ ends: day(-31) }),
      member({ extra: 1 }),
      { team: t1, staff: s1.id },
    ])
      assert.equal((await post(b, ops)).status, 400, JSON.stringify(b))
    assert.equal((await post(member(), ops, { nokey: true })).status, 400)
    assert.equal((await q.query('select 1 from team_member where staff=$1', [s1.id])).rowCount, 0)

    // Refusals.
    await refuse2(await post(member({ team: randomUUID() }), ops), 422, 'INVALID_TEAM')
    await refuse2(await post(member({ staff: randomUUID() }), ops), 422, 'INVALID_STAFF')
    await refuse2(await post(member({ staff: retired.id }), ops), 422, 'INVALID_STAFF')

    // A period that has ended.
    const key = randomUUID()
    const past = member()
    const r1 = await post(past, ops, { key })
    assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
    assert.equal(r1.headers.get('etag'), '"1"')
    const rec = await r1.json()
    assert.deepEqual([rec.version, rec.state, rec.related], [1, 'ended', [t1, s1.id]])
    const row1 = (await q.query('select * from team_member where id=$1', [rec.id])).rows[0]
    assert.deepEqual(
      [row1.team, row1.staff, row1.starts.toISOString(), row1.ends.toISOString()],
      [t1, s1.id, past.starts, past.ends],
    )
    assert.deepEqual(
      (
        await q.query(`select actor from audit_event where target=$1 and action='team_member_create'`, [
          rec.id,
        ])
      ).rows,
      [{ actor: ops.p }],
    )
    assert.equal((await (await post(past, ops, { key })).json()).id, rec.id)
    assert.equal((await post({ ...past, team: t2 }, ops, { key })).status, 409)
    assert.equal((await q.query('select 1 from team_member where staff=$1', [s1.id])).rowCount, 1)

    // Periods may touch but not overlap.
    const open = await post(member({ starts: day(-20), ends: undefined }), ops)
    assert.equal(open.status, 200, JSON.stringify(await open.clone().json()))
    const openRec = await open.json()
    assert.equal(openRec.state, 'current')
    await refuse2(
      await post(member({ starts: day(-10), ends: undefined }), ops),
      409,
      'MEMBERSHIP_OVERLAPS',
    )
    await refuse2(
      await post(member({ starts: day(-10), ends: day(-5) }), ops),
      409,
      'MEMBERSHIP_OVERLAPS',
    )
    await refuse2(
      await post(member({ starts: day(-35), ends: day(-29) }), ops),
      409,
      'MEMBERSHIP_OVERLAPS',
    )
    await refuse2(
      await post(member({ starts: day(5), ends: undefined }), ops),
      409,
      'MEMBERSHIP_OVERLAPS',
    )
    const before = await post(member({ starts: day(-60), ends: day(-30) }), ops)
    assert.equal(before.status, 200)
    // Another team, or another person, is a separate roster.
    const elsewhere = await (
      await post(member({ team: t2, starts: day(-10), ends: undefined }), ops)
    ).json()
    const mate = await (
      await post(member({ staff: s2.id, starts: day(-10), ends: undefined }), viewer)
    ).json()
    assert.ok(elsewhere.id && mate.id)

    // Reads.
    const one = await get('/' + openRec.id, ops)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    assert.equal(one.headers.get('cache-control'), 'no-store')
    const shown = await one.json()
    assert.deepEqual(Object.keys(shown).sort(), [
      'created_at',
      'id',
      'staff',
      'starts',
      'team',
      'updated_at',
      'version',
    ])
    assert.deepEqual([shown.team, shown.staff], [t1, s1.id])
    const ended = await (await get('/' + rec.id, viewer)).json()
    assert.deepEqual(Object.keys(ended).sort(), [
      'created_at',
      'ends',
      'id',
      'staff',
      'starts',
      'team',
      'updated_at',
      'version',
    ])
    assert.equal(Date.parse(ended.ends), Date.parse(past.ends))
    assert.equal((await get('/nope', ops)).status, 400)
    assert.equal((await get('/' + randomUUID(), ops)).status, 404)

    const ids = async (qs, u = ops) => (await (await get(qs, u)).json()).items.map((i) => i.id)
    assert.equal((await ids(`?staff=${s1.id}`)).length, 4)
    assert.deepEqual(await ids(`?staff=${s2.id}`, viewer), [mate.id])
    assert.deepEqual(await ids(`?team=${t2}`), [elsewhere.id])
    assert.deepEqual(await ids(`?team=${t1}&staff=${s2.id}`), [mate.id])
    assert.deepEqual(await ids(`?team=${t2}&staff=${s2.id}`), [])
    const p1 = await (await get(`?staff=${s1.id}&limit=3`, ops)).json()
    assert.equal(p1.items.length, 3)
    const p2 = await (
      await get(`?staff=${s1.id}&limit=3&cursor=${encodeURIComponent(p1.next_cursor)}`, ops)
    ).json()
    assert.equal(p2.items.length, 1)
    assert.equal(p2.next_cursor, undefined)
    assert.deepEqual(
      [...p1.items, ...p2.items].map((i) => i.id).sort(),
      (await ids(`?staff=${s1.id}`)).sort(),
    )
    assert.equal(
      (await get(`?staff=${s2.id}&cursor=${encodeURIComponent(p1.next_cursor)}`, ops)).status,
      400,
    )
    const after = encodeURIComponent(new Date(Date.now() + 60000).toISOString())
    assert.deepEqual(await ids(`?staff=${s1.id}&updated_after=${after}`), [])
    for (const b of ['?limit=0', '?team=nope', '?staff=nope', '?cursor=zzz', '?ends=x'])
      assert.equal((await get(b, ops)).status, 400, b)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from task where id=any($1)', [L.tasks])
    await run(`delete from dispatch where job in ${jobs}`, [L.vehicles])
    await run('delete from team_member where staff in (select id from staff where actor=any($1))', [
      made,
    ])
    await run('delete from shift where staff in (select id from staff where actor=any($1))', [made])
    await run('delete from fleet_unit where plate like $1', ['pl%' + tag + 'n%'])
    await run('delete from team where name=$1', ['tm' + tag])
    await run('delete from appointment where request=any($1)', [L.requests])
    await run('delete from audit_event where target in (select id from request where vehicle=any($1))', [
      L.vehicles,
    ])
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
})
