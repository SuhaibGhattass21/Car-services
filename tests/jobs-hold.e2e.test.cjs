require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('jobs hold: a department places an independent blocker', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'jo' + randomBytes(4).toString('hex'),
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
    const g = (scope) => [['post_jobs_id_hold', scope]]
    const ops = await account('staff', deptA, g('organization')),
      fin = await account('staff', deptB, g('organization')),
      tech = await account('staff', deptB, g('own')),
      coord = await account('staff', deptA, g('own')),
      nobody = await account('staff', deptA),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/jobs'
    const hold = (id, u, body, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(`${url}/${id}/hold`, {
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
    const holds = async (jobId) =>
      (await q.query('select * from job_hold where job=$1 order by opened', [jobId])).rows
    const body = (o = {}) => ({ reason: 'Waiting for parts', next_action: 'Chase the supplier', ...o })
    const a = await job()

    // Access and validation.
    assert.equal((await hold(a.id, null, body())).status, 401)
    for (const u of [cust, nobody]) assert.equal((await hold(a.id, u, body())).status, 403)
    assert.equal((await hold(a.id, ops, body(), { nokey: true })).status, 400)
    assert.equal((await hold('nope', ops, body())).status, 400)
    for (const b of [
      undefined,
      {},
      { reason: 'x' },
      { next_action: 'x' },
      body({ reason: ' ' }),
      body({ extra: 1 }),
      body({ work: 'nope' }),
      body({ work: 5 }),
    ])
      assert.equal((await hold(a.id, ops, b)).status, 400, JSON.stringify(b))
    await refuse(await hold(randomUUID(), ops, body()), 404, 'NOT_FOUND')
    await refuse(await hold(a.id, tech, body()), 404, 'NOT_FOUND')
    assert.equal((await holds(a.id)).length, 0)

    // A hold on the whole job, owned by the caller's department.
    const key = randomUUID()
    const ok = await hold(a.id, ops, body(), { key })
    assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
    const receipt = await ok.json()
    assert.deepEqual([receipt.version, receipt.state, receipt.related], [1, 'open', [a.id, a.req]])
    assert.equal(ok.headers.get('etag'), '"1"')
    const [row] = await holds(a.id)
    assert.deepEqual(
      [row.id, row.request, row.job, row.work, row.department, row.reason, row.next_action, row.cleared],
      [receipt.id, a.req, a.id, null, deptA, 'Waiting for parts', 'Chase the supplier', null],
    )
    L.holds.push(...(await holds(a.id)).map((h) => h.id))
    assert.deepEqual(await (await hold(a.id, ops, body(), { key })).json(), receipt, 'replay')
    await refuse(await hold(a.id, ops, body({ reason: 'Other' }), { key }), 409, 'IDEMPOTENCY_CONFLICT')
    assert.equal((await holds(a.id)).length, 1)
    // One open hold per department and scope. Another department holds independently.
    await refuse(await hold(a.id, ops, body()), 409, 'HOLD_EXISTS')
    const fin1 = await hold(
      a.id,
      fin,
      body({ reason: 'Deposit not verified', next_action: 'Verify the receipt' }),
    )
    assert.equal(fin1.status, 200, JSON.stringify(await fin1.clone().json()))
    assert.equal((await holds(a.id)).length, 2)
    assert.equal((await holds(a.id))[1].department, deptB)
    // Once cleared, the department can hold again.
    await q.query(`update job_hold set cleared=now(),cleared_by=$2 where id=$1`, [receipt.id, ops.id])
    assert.equal((await hold(a.id, ops, body())).status, 200)
    assert.equal((await holds(a.id)).length, 3)

    // A hold on one work order.
    const w = await work(a),
      wDone = await work(a, 'completed'),
      wOther = await work(await job())
    await refuse(await hold(a.id, ops, body({ work: wDone })), 422, 'INVALID_WORK')
    await refuse(await hold(a.id, ops, body({ work: wOther })), 422, 'INVALID_WORK')
    await refuse(await hold(a.id, ops, body({ work: randomUUID() })), 422, 'INVALID_WORK')
    const wh = await hold(a.id, ops, body({ work: w }))
    assert.equal(wh.status, 200, JSON.stringify(await wh.clone().json()))
    assert.equal(
      (await q.query('select work from job_hold where id=$1', [(await wh.json()).id])).rows[0].work,
      w,
    )
    await refuse(await hold(a.id, ops, body({ work: w })), 409, 'HOLD_EXISTS')

    // Reach: a coordinator, or a task holder, may hold. Closed jobs cannot be held.
    const mine = await job({ coordinator: coord.id })
    assert.equal((await hold(mine.id, coord, body())).status, 200)
    const role = randomUUID()
    roles.push(role)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [role, 'tk' + tag])
    const task = randomUUID()
    L.tasks.push(task)
    await q.query(
      `insert into task(id,department,role,job,kind,target_type,target,owner,state) values($1,$2,$3,$4,'k','t',$5,$6,'claimed')`,
      [task, deptB, role, a.id, randomUUID(), tech.id],
    )
    const t1 = await hold(a.id, tech, body({ reason: 'Technical review', work: w }))
    assert.equal(t1.status, 200, JSON.stringify(await t1.clone().json()))
    for (const state of ['closed', 'terminated'])
      await refuse(await hold((await job({ state })).id, ops, body()), 409, 'JOB_CLOSED')
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where action='job_hold_open' and actor=any($1)`,
          [made],
        )
      ).rows[0].n >= 5,
      true,
    )
    void work
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const holds = (
      await q.query('select id from job_hold where job=any($1)', [L.jobs]).catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where target=any($1)', [holds])
    await run('delete from job_hold where id=any($1)', [holds])
    await run('delete from task where id=any($1)', [L.tasks])
    await run('delete from work_order where id=any($1)', [L.works])
    await run('delete from request_item where id=any($1)', [L.items])
    await run('delete from job where id=any($1)', [L.jobs])
    await run('delete from request where id=any($1)', [L.requests])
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
