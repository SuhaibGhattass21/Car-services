require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('teams: Operations builds, moves and staffs field teams', { timeout: 180000 }, async () => {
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
        ['post_teams', 'organization'],
        ['get_teams', 'organization'],
        ['get_teams_id', 'organization'],
        ['post_teams_id_availability', 'organization'],
        ['post_teams_id_district', 'organization'],
        ['post_teams_id_members', 'organization'],
      ]),
      viewer = await account('staff', [
        ['get_teams', 'own'],
        ['get_teams_id', 'own'],
      ]),
      viewer_ops = ops,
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

    const base = url.replace('/requests', '/teams')
    const send = (path, b, u, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(base + path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
          ...(o.match ? { 'if-match': `"${o.match}"` } : {}),
        },
        body: JSON.stringify(b),
      })
    }
    const post = (b, u, o) => send('', b, u, o)
    const get = (path, u) =>
      fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const verOf = async (id) =>
      (await q.query('select version from team where id=$1', [id])).rows[0].version
    const act = async (id, what, b, u = ops, o = {}) =>
      send(`/${id}/${what}`, b, u, { match: o.match ?? (await verOf(id)), ...o })
    const refuse2 = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const districts = []
    const districtOf = async (active = true) => {
      const id = randomUUID()
      districts.push(id)
      await q.query(`insert into district(id,code,name,boundary,active) values($1,$2,'D','{}',$3)`, [
        id,
        'dc' + tag + districts.length,
        active,
      ])
      return id
    }
    const d1 = await districtOf(),
      d2 = await districtOf(),
      dOff = await districtOf(false)
    const s1 = await account('staff'),
      s2 = await account('staff'),
      retired = await account('staff')
    await q.query(`update staff set active=false where id=$1`, [retired.id])
    const t0 = Date.now()
    const day = (n) => new Date(t0 + n * 86400000).toISOString()
    const sample = (o = {}) => ({ district: d1, name: 'tm' + tag, skills: ['tow', 'brakes'], ...o })

    // Who may call.
    assert.equal((await post(sample())).status, 401)
    assert.equal((await get('')).status, 401)
    for (const u of [nobody, owner, viewer]) assert.equal((await post(sample(), u)).status, 403)
    for (const u of [nobody, owner]) {
      assert.equal((await get('', u)).status, 403)
      assert.equal((await get('/' + randomUUID(), u)).status, 403)
      for (const [w, b] of [
        ['availability', { status: 'busy' }],
        ['district', { district: d1, starts: day(0) }],
        ['members', { staff: s1.id, starts: day(0) }],
      ])
        assert.equal((await send(`/${randomUUID()}/${w}`, b, u, { match: 1 })).status, 403)
    }

    // Creating a team.
    for (const b of [
      {},
      sample({ name: ' ' }),
      sample({ district: 'nope' }),
      sample({ skills: 'tow' }),
      sample({ skills: [''] }),
      sample({ skills: ['Tow', 'tow'] }),
      sample({ skills: [5] }),
      sample({ extra: 1 }),
      { district: d1, name: 'x' },
    ])
      assert.equal((await post(b, ops)).status, 400, JSON.stringify(b))
    assert.equal((await post(sample(), ops, { nokey: true })).status, 400)
    await refuse2(await post(sample({ district: randomUUID() }), ops), 422, 'INVALID_DISTRICT')
    await refuse2(await post(sample({ district: dOff }), ops), 422, 'INVALID_DISTRICT')
    assert.equal(
      (await q.query('select 1 from team where name like $1', ['tm' + tag + '%'])).rowCount,
      0,
    )

    const key = randomUUID()
    const first = sample({ name: '  tm' + tag + '  ' })
    const r1 = await post(first, ops, { key })
    assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
    assert.equal(r1.headers.get('etag'), '"1"')
    const rec = await r1.json()
    assert.deepEqual([rec.version, rec.state, rec.related], [1, 'available', [d1]])
    const row1 = (await q.query('select * from team where id=$1', [rec.id])).rows[0]
    assert.deepEqual(
      [row1.district, row1.name, row1.skills, row1.status],
      [d1, 'tm' + tag, ['tow', 'brakes'], 'available'],
    )
    assert.deepEqual(
      (await q.query(`select actor from audit_event where target=$1 and action='team_create'`, [rec.id]))
        .rows,
      [{ actor: ops.p }],
    )
    assert.equal((await (await post(first, ops, { key })).json()).id, rec.id)
    assert.equal((await post({ ...first, skills: [] }, ops, { key })).status, 409)
    await refuse2(await post(sample({ name: 'TM' + tag.toUpperCase() }), ops), 409, 'DUPLICATE_NAME')
    const teamB = await (await post(sample({ name: 'tm' + tag + 'b', skills: [] }), ops)).json()
    const teamC = await (await post(sample({ district: d2 }), viewer_ops)).json()
    assert.ok(teamB.id && teamC.id)
    const team = rec.id

    // Reads.
    const one = await get('/' + team, ops)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    assert.equal(one.headers.get('cache-control'), 'no-store')
    const shown = await one.json()
    assert.deepEqual(Object.keys(shown).sort(), [
      'created_at',
      'district',
      'id',
      'name',
      'skills',
      'status',
      'updated_at',
      'version',
    ])
    assert.deepEqual(
      [shown.name, shown.skills, shown.status],
      ['tm' + tag, ['tow', 'brakes'], 'available'],
    )
    assert.equal((await get('/' + team, viewer)).status, 200)
    assert.equal((await get('/nope', ops)).status, 400)
    assert.equal((await get('/' + randomUUID(), ops)).status, 404)
    const ids = async (qs, u = ops) => (await (await get(qs, u)).json()).items.map((i) => i.id)
    assert.deepEqual(await ids(`?district=${d1}`), [team, teamB.id])
    assert.deepEqual(await ids(`?district=${d2}`, viewer), [teamC.id])
    assert.deepEqual(await ids(`?district=${dOff}`), [])
    const p1 = await (await get(`?district=${d1}&limit=1`, ops)).json()
    assert.deepEqual(
      p1.items.map((i) => i.id),
      [team],
    )
    const p2 = await (
      await get(`?district=${d1}&limit=1&cursor=${encodeURIComponent(p1.next_cursor)}`, ops)
    ).json()
    assert.deepEqual(
      p2.items.map((i) => i.id),
      [teamB.id],
    )
    assert.equal(p2.next_cursor, undefined)
    assert.equal(
      (await get(`?district=${d2}&cursor=${encodeURIComponent(p1.next_cursor)}`, ops)).status,
      400,
    )
    const after = encodeURIComponent(new Date(Date.now() + 60000).toISOString())
    assert.deepEqual(await ids(`?district=${d1}&updated_after=${after}`), [])
    for (const b of ['?limit=0', '?district=nope', '?cursor=zzz', '?status=busy'])
      assert.equal((await get(b, ops)).status, 400, b)

    // Availability.
    for (const b of [
      {},
      { status: 'asleep' },
      { status: 'unavailable' },
      { status: 'busy', reason: ' ' },
      { status: 'busy', x: 1 },
    ])
      assert.equal((await act(team, 'availability', b)).status, 400, JSON.stringify(b))
    assert.equal((await send(`/${team}/availability`, { status: 'busy' }, ops)).status, 400)
    await refuse2(
      await act(team, 'availability', { status: 'busy' }, ops, { match: 9 }),
      412,
      'STALE_VERSION',
    )
    await refuse2(
      await act(randomUUID(), 'availability', { status: 'busy' }, ops, { match: 1 }),
      404,
      'NOT_FOUND',
    )
    await refuse2(await act(team, 'availability', { status: 'available' }), 409, 'UNCHANGED')
    const busy = await act(team, 'availability', { status: 'busy' })
    assert.equal(busy.status, 200, JSON.stringify(await busy.clone().json()))
    assert.equal(busy.headers.get('etag'), '"2"')
    assert.deepEqual([(await busy.json()).state, await verOf(team)], ['busy', 2])
    // A live dispatch keeps the team from going back to available.
    const j1 = await job()
    const dispatchId = randomUUID()
    await q.query(
      `insert into dispatch(id,job,team,district,origin,readiness,assigned,state) values($1,$2,$3,$4,'o','{}',now(),'accepted')`,
      [dispatchId, j1.id, team, d1],
    )
    await refuse2(await act(team, 'availability', { status: 'available' }), 409, 'LIVE_DISPATCH')
    const out = await act(team, 'availability', { status: 'unavailable', reason: 'Vehicle down' })
    assert.equal(out.status, 200)
    assert.equal((await out.json()).state, 'unavailable')
    assert.deepEqual(
      (
        await q.query(
          `select reason, after_data from audit_event where target=$1 and action='team_availability' order by occurred desc limit 1`,
          [team],
        )
      ).rows,
      [{ reason: 'Vehicle down', after_data: { from: 'busy', to: 'unavailable' } }],
    )
    await q.query(`update dispatch set state='completed' where id=$1`, [dispatchId])
    const back = await act(team, 'availability', { status: 'available' })
    assert.equal(back.status, 200)
    assert.deepEqual([(await back.json()).state, await verOf(team)], ['available', 4])
    const akey = randomUUID()
    const same = { status: 'returning' }
    const ok = await act(team, 'availability', same, ops, { key: akey, match: 4 })
    assert.equal(ok.status, 200)
    const replay = await act(team, 'availability', same, ops, { key: akey, match: 4 })
    assert.equal(replay.status, 200)
    assert.equal((await replay.json()).version, 5)
    assert.equal(await verOf(team), 5)
    assert.equal(
      (await act(team, 'availability', { status: 'busy' }, ops, { key: akey, match: 4 })).status,
      409,
    )
    await act(team, 'availability', { status: 'available' })

    // District.
    for (const b of [
      {},
      { district: d2 },
      { starts: day(0) },
      { district: 'nope', starts: day(0) },
      { district: d2, starts: 'now' },
      { district: d2, starts: day(0), x: 1 },
    ])
      assert.equal((await act(team, 'district', b)).status, 400, JSON.stringify(b))
    await refuse2(await act(team, 'district', { district: d2, starts: day(5) }), 422, 'INVALID_START')
    await refuse2(
      await act(team, 'district', { district: randomUUID(), starts: day(0) }),
      422,
      'INVALID_DISTRICT',
    )
    await refuse2(
      await act(team, 'district', { district: dOff, starts: day(0) }),
      422,
      'INVALID_DISTRICT',
    )
    await refuse2(await act(team, 'district', { district: d1, starts: day(0) }), 409, 'UNCHANGED')
    await refuse2(
      await act(team, 'district', { district: d2, starts: day(0) }, ops, { match: 99 }),
      412,
      'STALE_VERSION',
    )
    await q.query(`update dispatch set state='assigned' where id=$1`, [dispatchId])
    await refuse2(await act(team, 'district', { district: d2, starts: day(0) }), 409, 'LIVE_DISPATCH')
    assert.equal((await q.query('select district from team where id=$1', [team])).rows[0].district, d1)
    await q.query(`update dispatch set state='failed' where id=$1`, [dispatchId])
    const before = await verOf(team)
    const moved = await act(team, 'district', { district: d2, starts: day(-1) })
    assert.equal(moved.status, 200, JSON.stringify(await moved.clone().json()))
    const movedRec = await moved.json()
    assert.deepEqual([movedRec.version, movedRec.related], [before + 1, [d2]])
    assert.equal((await q.query('select district from team where id=$1', [team])).rows[0].district, d2)
    assert.deepEqual(await ids(`?district=${d2}`), [teamC.id, team])
    assert.equal((await act(team, 'district', { district: d1, starts: day(0) })).status, 200)

    // Members.
    const add = (id, b, u, o) => act(id, 'members', b, u, o)
    for (const b of [
      {},
      { staff: s1.id },
      { starts: day(-1) },
      { staff: 'nope', starts: day(-1) },
      { staff: s1.id, starts: day(-1), ends: day(-1) },
      { staff: s1.id, starts: day(-1), x: 1 },
    ])
      assert.equal((await add(team, b)).status, 400, JSON.stringify(b))
    await refuse2(await add(team, { staff: retired.id, starts: day(-30) }), 422, 'INVALID_STAFF')
    await refuse2(await add(team, { staff: randomUUID(), starts: day(-30) }), 422, 'INVALID_STAFF')
    await refuse2(
      await add(team, { staff: s1.id, starts: day(-30) }, ops, { match: 99 }),
      412,
      'STALE_VERSION',
    )
    await refuse2(
      await add(randomUUID(), { staff: s1.id, starts: day(-30) }, ops, { match: 1 }),
      404,
      'NOT_FOUND',
    )
    const offTeam = randomUUID()
    await q.query(`insert into team(id,district,name,skills,status) values($1,$2,$3,'[]','available')`, [
      offTeam,
      dOff,
      'tm' + tag + 'off',
    ])
    await refuse2(await add(offTeam, { staff: s1.id, starts: day(-30) }), 409, 'DISTRICT_INACTIVE')
    assert.equal((await q.query('select 1 from team_member where staff=$1', [s1.id])).rowCount, 0)

    const v0 = await verOf(team)
    const mkey = randomUUID()
    const m1body = { staff: s1.id, starts: day(-30), ends: day(-20) }
    const m1 = await add(team, m1body, ops, { key: mkey })
    assert.equal(m1.status, 200, JSON.stringify(await m1.clone().json()))
    const mrec = await m1.json()
    assert.deepEqual([mrec.version, mrec.state, mrec.related], [1, 'ended', [team, s1.id]])
    assert.equal(await verOf(team), v0 + 1)
    const mrow = (await q.query('select * from team_member where id=$1', [mrec.id])).rows[0]
    assert.deepEqual([mrow.team, mrow.staff, mrow.ends.toISOString()], [team, s1.id, m1body.ends])
    assert.equal((await add(team, m1body, ops, { key: mkey, match: v0 })).status, 200)
    assert.equal((await q.query('select 1 from team_member where staff=$1', [s1.id])).rowCount, 1)
    // Touching periods are fine; overlap on this team, or a clash with another team, is not.
    const m2 = await add(team, { staff: s1.id, starts: day(-20) })
    assert.equal(m2.status, 200)
    assert.equal((await m2.json()).state, 'current')
    await refuse2(
      await add(team, { staff: s1.id, starts: day(-10), ends: day(-5) }),
      409,
      'MEMBERSHIP_OVERLAPS',
    )
    await refuse2(
      await add(teamB.id, { staff: s1.id, starts: day(-10), ends: day(-5) }),
      409,
      'SCHEDULE_CONFLICT',
    )
    await refuse2(
      await add(teamB.id, { staff: s1.id, starts: day(-40), ends: day(-29) }),
      409,
      'SCHEDULE_CONFLICT',
    )
    assert.equal((await add(teamB.id, { staff: s1.id, starts: day(-60), ends: day(-30) })).status, 200)
    assert.equal((await add(teamB.id, { staff: s2.id, starts: day(-10) })).status, 200)
    assert.equal(
      (await q.query('select 1 from team_member where staff=any($1)', [[s1.id, s2.id]])).rowCount,
      4,
    )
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
    await run('delete from team where name like $1', ['tm' + tag + '%'])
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
