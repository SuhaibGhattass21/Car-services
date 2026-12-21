require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('jobs linked: a later service becomes a linked request', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'jl' + randomBytes(4).toString('hex'),
    deptA = randomUUID(),
    deptB = randomUUID(),
    policy = randomUUID(),
    made = [],
    keys = [],
    roles = [],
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
      tasks: [],
    }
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
    const g = (scope) => [['post_jobs_id_linked', scope]]
    const ops = await account('staff', deptA, g('organization')),
      fin = await account('staff', deptB, g('organization')),
      tech = await account('staff', deptB, g('own')),
      coord = await account('staff', deptA, g('own')),
      nobody = await account('staff', deptA),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/jobs'
    const linked = (id, u, body, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(`${url}/${id}/linked`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const refuse = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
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
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,$6)`,
        [id, 'J' + id.slice(0, 12), req, vehicle, o.coordinator ?? ops.id, o.state ?? 'active'],
      )
      return { id, req }
    }
    const work = async (j, state = 'in_progress') => {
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
      return id
    }
    const services = [await newService(), await newService(), await newService()]
    const offService = await newService()
    await q.query('update service set active=false where id=$1', [offService])
    const ownerCust = await account('customer', deptA)
    const a = await job()
    await q.query('update job set owner=$2 where id=$1', [a.id, ownerCust.id])
    await q.query('update request set owner=$2 where id=$1', [a.req, ownerCust.id])
    await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
      randomUUID(),
      a.req,
      services[0],
    ])
    const body = (o = {}) => ({
      service_ids: [services[1]],
      reason: 'Customer asked for a second service',
      ...o,
    })
    const mine = async (id) => (await q.query('select * from request where id=$1', [id])).rows[0]

    // Access and validation.
    assert.equal((await linked(a.id, null, body())).status, 401)
    for (const u of [cust, nobody]) assert.equal((await linked(a.id, u, body())).status, 403)
    assert.equal((await linked(a.id, ops, body(), { nokey: true })).status, 400)
    assert.equal((await linked('nope', ops, body())).status, 400)
    for (const b of [
      undefined,
      {},
      { service_ids: [services[1]] },
      body({ reason: ' ' }),
      body({ service_ids: [] }),
      body({ service_ids: [services[1], services[1]] }),
      body({ service_ids: ['x'] }),
      body({ extra: 1 }),
    ])
      assert.equal((await linked(a.id, ops, b)).status, 400, JSON.stringify(b))
    await refuse(await linked(randomUUID(), ops, body()), 404, 'NOT_FOUND')
    await refuse(await linked(a.id, tech, body()), 404, 'NOT_FOUND')
    await refuse(await linked(a.id, ops, body({ service_ids: [randomUUID()] })), 422, 'INVALID_SERVICES')
    await refuse(await linked(a.id, ops, body({ service_ids: [offService] })), 422, 'INVALID_SERVICES')
    await refuse(await linked(a.id, ops, body({ service_ids: [services[0]] })), 422, 'DUPLICATE_SERVICE')
    assert.equal(
      (await q.query('select count(*)::int n from request where parent_job=$1', [a.id])).rows[0].n,
      0,
    )

    // The linked request.
    const key = randomUUID()
    const ok = await linked(a.id, ops, body({ service_ids: [services[1], services[2]] }), { key })
    assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
    const receipt = await ok.json()
    assert.deepEqual([receipt.version, receipt.state, receipt.related], [1, 'submitted', [a.id]])
    assert.equal(ok.headers.get('etag'), '"1"')
    const r = await mine(receipt.id)
    const orig = await mine(a.req)
    assert.deepEqual(
      [
        r.owner,
        r.vehicle,
        r.parent_job,
        r.creator,
        r.channel,
        r.priority,
        r.state,
        r.method,
        r.issue,
        r.guest_phone,
        r.contact_name,
        r.verification,
      ],
      [
        ownerCust.id,
        vehicle,
        a.id,
        ops.p,
        'internal',
        'scheduled',
        'submitted',
        'undecided',
        'Customer asked for a second service',
        orig.guest_phone,
        orig.contact_name,
        orig.verification,
      ],
    )
    assert.match(r.ref, /^LK-[0-9A-F]{12}$/)
    L.requests.push(receipt.id)
    assert.deepEqual(
      (
        await q.query('select service from request_item where request=$1 order by service', [receipt.id])
      ).rows.map((x) => x.service),
      [services[1], services[2]].sort(),
    )
    assert.equal(
      (await q.query('select count(*)::int n from fee_offer where request=$1', [receipt.id])).rows[0].n,
      0,
      'commercials start fresh',
    )
    assert.deepEqual(
      await (await linked(a.id, ops, body({ service_ids: [services[1], services[2]] }), { key })).json(),
      receipt,
      'replay',
    )
    await refuse(await linked(a.id, ops, body(), { key }), 409, 'IDEMPOTENCY_CONFLICT')
    assert.equal(
      (await q.query('select count(*)::int n from request where parent_job=$1', [a.id])).rows[0].n,
      1,
    )
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where target=$1 and action='job_linked_request'`,
          [receipt.id],
        )
      ).rows[0].n,
      1,
    )

    // Reach, and closed jobs.
    const own = await job({ coordinator: coord.id })
    const c1 = await linked(own.id, coord, body())
    assert.equal(c1.status, 200, JSON.stringify(await c1.clone().json()))
    L.requests.push((await c1.json()).id)
    const role = randomUUID()
    roles.push(role)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [role, 'tk' + tag])
    const task = randomUUID()
    L.tasks.push(task)
    await q.query(
      `insert into task(id,department,role,job,kind,target_type,target,owner,state) values($1,$2,$3,$4,'k','t',$5,$6,'claimed')`,
      [task, deptB, role, a.id, randomUUID(), tech.id],
    )
    const t1 = await linked(a.id, tech, body({ service_ids: [services[2]] }))
    assert.equal(t1.status, 200, JSON.stringify(await t1.clone().json()))
    L.requests.push((await t1.json()).id)
    for (const state of ['closed', 'terminated'])
      await refuse(await linked((await job({ state })).id, ops, body()), 409, 'JOB_CLOSED')
    // A guest job keeps its guest contact and has no owner.
    const guest = await job()
    const g1 = await linked(guest.id, ops, body())
    assert.equal(g1.status, 200)
    const gid = (await g1.json()).id
    L.requests.push(gid)
    assert.equal((await mine(gid)).owner, null)
    void work
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const linkedReqs = (
      await q
        .query('select id from request where parent_job=any($1)', [L.jobs])
        .catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    const all = [...new Set([...L.requests, ...linkedReqs])]
    await run('delete from audit_event where target=any($1)', [all])
    await run('delete from request_item where request=any($1)', [all])
    await run('delete from task where id=any($1)', [L.tasks])
    await run('delete from work_order where id=any($1)', [L.works])
    await run('delete from request where parent_job=any($1)', [L.jobs])
    await run('delete from job where id=any($1)', [L.jobs])
    await run('delete from request where id=any($1)', [all])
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
    await run('delete from department where id=any($1)', [[deptA, deptB]])
    await q.end().catch(() => {})
  }
})
