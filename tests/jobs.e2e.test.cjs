require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('jobs: staff page the jobs they reach', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'jb' + randomBytes(4).toString('hex'),
    deptA = randomUUID(),
    deptB = randomUUID(),
    policy = randomUUID(),
    made = [],
    roles = [],
    L = { lookups: [], vehicles: [], requests: [], jobs: [], tasks: [], offers: [], custody: [] }
  let app
  const account = async (kind, dept, grants = []) => {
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
    for (const d of [deptA, deptB])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [d, d.slice(0, 8) + tag],
      )
    const grant = (scope) => [
      ['get_jobs', scope],
      ['get_jobs_id', scope],
    ]
    const ops = await account('staff', deptA, grant('organization')),
      coord = await account('staff', deptA, grant('own')),
      dept = await account('staff', deptA, grant('department')),
      deptOther = await account('staff', deptB, grant('department')),
      nobody = await account('staff', deptA),
      cust = await account('customer'),
      owner = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/jobs'
    const get = (path, u) =>
      fetch(url + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const make = await lookup('make'),
      model = await lookup('model', make)
    const vehicle = async (n) => {
      const id = randomUUID()
      L.vehicles.push(id)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4||$5)`,
        [id, make, model, n, tag],
      )
      return id
    }
    const v1 = await vehicle(1),
      v2 = await vehicle(2)
    await q.query(
      `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','draft')`,
      [policy, 'f' + tag],
    )
    const request = async (v) => {
      const id = randomUUID()
      L.requests.push(id)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed')`,
        [id, 'R' + id.slice(0, 12), v],
      )
      return id
    }
    const job = async (req, v, o = {}) => {
      const id = randomUUID()
      L.jobs.push(id)
      await q.query(
        `insert into job(id,ref,request,vehicle,owner,coordinator,initial_offer,custody,state,closed_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          id,
          'J' + id.slice(0, 12),
          req,
          v,
          o.owner ?? null,
          o.coordinator ?? ops.id,
          o.offer ?? null,
          o.custody ?? null,
          o.state ?? 'active',
          o.state === 'closed' ? new Date() : null,
        ],
      )
      return id
    }
    const r1 = await request(v1),
      r2 = await request(v2),
      r3 = await request(v1)
    const offer = randomUUID()
    L.offers.push(offer)
    await q.query(
      `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,1,'initial',1,0,$3,$4,'accepted')`,
      [offer, r1, policy, ops.id],
    )
    const custody = randomUUID()
    L.custody.push(custody)
    await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),'held')`, [
      custody,
      v1,
    ])
    const j1 = await job(r1, v1, { owner: owner.id, offer, custody, coordinator: coord.id }),
      j2 = await job(r2, v2, { state: 'closed' }),
      j3 = await job(r3, v1, { state: 'ready' })

    // Access and validation.
    assert.equal((await get('')).status, 401)
    for (const u of [cust, nobody]) assert.equal((await get('', u)).status, 403)
    for (const bad of [
      '?limit=0',
      '?request=nope',
      '?state=bogus',
      '?cursor=zz',
      '?unknown=1',
      '?custody=x',
    ])
      assert.equal((await get(bad, ops)).status, 400, bad)

    // Shape and filters.
    const res = await get('?request=' + r1, ops)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const [rec] = (await res.json()).items
    assert.deepEqual(
      [
        rec.id,
        rec.request,
        rec.vehicle,
        rec.owner,
        rec.coordinator,
        rec.initial_offer,
        rec.custody,
        rec.state,
        rec.closed_at,
        rec.version,
      ],
      [j1, r1, v1, owner.id, coord.id, offer, custody, 'active', undefined, 1],
    )
    assert.match(rec.ref, /^J/)
    const j2rec = (await (await get('?request=' + r2, ops)).json()).items[0]
    assert.deepEqual(
      [j2rec.owner, j2rec.initial_offer, j2rec.custody, typeof j2rec.closed_at],
      [undefined, undefined, undefined, 'string'],
    )
    const ids = async (qs, u = ops) => (await (await get(qs, u)).json()).items.map((i) => i.id).sort()
    const mineIds = [j1, j2, j3].sort()
    assert.deepEqual(await ids(`?vehicle=${v1}&request=${r3}`), [j3])
    assert.deepEqual(await ids('?owner=' + owner.id), [j1])
    assert.deepEqual(await ids('?initial_offer=' + offer), [j1])
    assert.deepEqual(await ids('?custody=' + custody), [j1])
    assert.deepEqual(await ids(`?state=closed&request=${r2}`), [j2])
    assert.deepEqual(await ids(`?state=ready&request=${r2}`), [])
    assert.deepEqual(await ids('?updated_after=2999-01-01T00:00:00Z'), [])
    assert.deepEqual(
      (await ids('?coordinator=' + ops.id)).filter((i) => mineIds.includes(i)),
      [j2, j3].sort(),
    )
    // Paging, with a cursor bound to its filters.
    const p1 = await (await get('?limit=1&coordinator=' + ops.id, ops)).json()
    assert.equal(p1.items.length, 1)
    assert.ok(p1.next_cursor)
    const seen = [p1.items[0].id]
    let cursor = p1.next_cursor
    while (cursor) {
      const page = await (
        await get(`?limit=1&coordinator=${ops.id}&cursor=${encodeURIComponent(cursor)}`, ops)
      ).json()
      seen.push(...page.items.map((i) => i.id))
      cursor = page.next_cursor
    }
    assert.equal(new Set(seen).size, seen.length)
    assert.ok(mineIds.filter((i) => i !== j1).every((i) => seen.includes(i)))
    assert.equal(
      (await get(`?limit=1&coordinator=${coord.id}&cursor=${encodeURIComponent(p1.next_cursor)}`, ops))
        .status,
      400,
    )

    // Reach: coordinators see their own jobs, departments see jobs on their tasks.
    assert.deepEqual(await ids('?request=' + r1, coord), [j1])
    assert.deepEqual(await ids('?request=' + r2, coord), [])
    assert.deepEqual(await ids('?request=' + r3, dept), [])
    const role = randomUUID()
    roles.push(role)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [role, 'tk' + tag])
    const task = async (col, id, department) => {
      const t = randomUUID()
      L.tasks.push(t)
      await q.query(
        `insert into task(id,department,role,${col},kind,target_type,target,state) values($1,$2,$3,$4,'k','t',$5,'queued')`,
        [t, department, role, id, randomUUID()],
      )
    }
    await task('job', j3, deptA)
    await task('request', r2, deptA)
    assert.deepEqual(await ids('?request=' + r3, dept), [j3])
    assert.deepEqual(await ids('?request=' + r2, dept), [j2])
    assert.deepEqual(await ids('?request=' + r1, dept), [])
    assert.deepEqual(await ids('?request=' + r3, deptOther), [])

    // Detail: the same reach, one record with its version.
    assert.equal((await get('/' + j1)).status, 401)
    for (const u of [cust, nobody]) assert.equal((await get('/' + j1, u)).status, 403)
    assert.equal((await get('/nope', ops)).status, 400)
    assert.equal((await get('/' + randomUUID(), ops)).status, 404)
    const one = await get('/' + j1, ops)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    assert.equal(one.headers.get('cache-control'), 'no-store')
    const d = await one.json()
    assert.deepEqual(
      [
        d.id,
        d.ref,
        d.request,
        d.vehicle,
        d.owner,
        d.coordinator,
        d.initial_offer,
        d.custody,
        d.state,
        d.closed_at,
      ],
      [j1, rec.ref, r1, v1, owner.id, coord.id, offer, custody, 'active', undefined],
    )
    const closed = await (await get('/' + j2, ops)).json()
    assert.deepEqual(
      [closed.state, typeof closed.closed_at, closed.owner],
      ['closed', 'string', undefined],
    )
    assert.equal((await get('/' + j1, coord)).status, 200)
    assert.equal((await get('/' + j2, coord)).status, 404, 'not their job and no task')
    assert.equal((await get('/' + j3, dept)).status, 200)
    assert.equal((await get('/' + j1, dept)).status, 404)
    assert.equal((await get('/' + j3, deptOther)).status, 404)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from task where id=any($1)', [L.tasks])
    await run('delete from job where id=any($1)', [L.jobs])
    await run('delete from custody where id=any($1)', [L.custody])
    await run('delete from fee_offer where id=any($1)', [L.offers])
    await run('delete from request where id=any($1)', [L.requests])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from policy where id=$1', [policy])
    await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from department where id=any($1)', [[deptA, deptB]])
    await q.end().catch(() => {})
  }
})
