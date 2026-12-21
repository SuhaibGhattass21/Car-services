require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('jobs work orders: pending work is planned on an item', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'jw' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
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
      custody: [],
      subs: [],
      qcs: [],
      invoices: [],
      payments: [],
      providers: [],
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
    const ops = await account('staff', [['post_jobs_id_work_orders', 'organization']]),
      coord = await account('staff', [['post_jobs_id_work_orders', 'own']]),
      other = await account('staff', [['post_jobs_id_work_orders', 'own']]),
      nobody = await account('staff'),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/jobs'
    const add = (id, u, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(`${url}/${id}/work-orders`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
          ...(o.match === null ? {} : { 'if-match': `"${o.match ?? 1}"` }),
        },
        body: JSON.stringify(o.body),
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

    const item = async (j) => {
      const id = randomUUID()
      L.items.push(id)
      await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
        id,
        j.req,
        await newService(),
      ])
      return id
    }
    const provider = async (active) => {
      const id = randomUUID()
      L.providers.push(id)
      await q.query(
        `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'P','workshop',true,'+201000000009','a','[]','[]',$2)`,
        [id, active],
      )
      return id
    }
    const stateOf = async (id) =>
      (await q.query(`select state from work_order where id=$1`, [id])).rows[0]?.state
    const count = async (jobId) =>
      (await q.query(`select count(*)::int n from work_order where job=$1`, [jobId])).rows[0].n

    // Access and shape.
    const a = await job(),
      ia = await item(a)
    const body = { item: ia, scope: 'Replace pads' }
    assert.equal((await add(a.id, null, { body })).status, 401)
    for (const u of [cust, nobody]) assert.equal((await add(a.id, u, { body })).status, 403)
    assert.equal((await add(a.id, ops, { body, nokey: true })).status, 400)
    assert.equal((await add(a.id, ops, { body, match: null })).status, 400)
    assert.equal((await add('nope', ops, { body })).status, 400)
    for (const bad of [
      {},
      { item: ia },
      { scope: 'x' },
      { item: 'nope', scope: 'x' },
      { item: ia, scope: '  ' },
      { item: ia, scope: 'x', extra: 1 },
      { item: ia, scope: 'x', workshop: 'nope' },
      { item: ia, scope: 'x', due: 'tomorrow' },
      { item: ia, scope: 'x'.repeat(2001) },
    ])
      assert.equal((await add(a.id, ops, { body: bad })).status, 400, JSON.stringify(bad).slice(0, 60))
    await refuse(await add(randomUUID(), ops, { body }), 404, 'NOT_FOUND')
    await refuse(await add(a.id, other, { body }), 404, 'NOT_FOUND')
    await refuse(await add(a.id, ops, { body, match: 4 }), 412, 'STALE_VERSION')
    for (const state of ['ready', 'released', 'closed', 'terminated']) {
      const j = await job({ state })
      await refuse(
        await add(j.id, ops, { body: { item: await item(j), scope: 's' } }),
        409,
        'JOB_NOT_OPEN',
      )
    }
    const b = await job()
    await refuse(
      await add(a.id, ops, { body: { item: await item(b), scope: 's' } }),
      422,
      'INVALID_ITEM',
    )
    await refuse(
      await add(a.id, ops, { body: { ...body, workshop: await provider(false) } }),
      422,
      'INVALID_WORKSHOP',
    )
    await refuse(
      await add(a.id, ops, { body: { ...body, workshop: randomUUID() } }),
      422,
      'INVALID_WORKSHOP',
    )
    await refuse(
      await add(a.id, ops, { body: { ...body, due: '2020-01-01T00:00:00Z' } }),
      422,
      'INVALID_DUE',
    )
    assert.equal(await count(a.id), 0, 'a refusal changes nothing')

    // A plain work order, then the same item again.
    const key = randomUUID()
    const ok = await add(a.id, ops, { key, body: { item: ia, scope: '  Replace pads ' } })
    assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
    const receipt = await ok.json()
    assert.deepEqual([receipt.version, receipt.state, receipt.related], [1, 'pending', [a.id]])
    assert.equal(ok.headers.get('etag'), '"1"')
    const wo = (await q.query('select * from work_order where id=$1', [receipt.id])).rows[0]
    assert.deepEqual(
      [
        wo.job,
        wo.item,
        wo.scope,
        wo.state,
        wo.workshop,
        wo.due,
        wo.version,
        /^WO-[0-9A-F]{12}$/.test(wo.ref),
      ],
      [a.id, ia, 'Replace pads', 'pending', null, null, 1, true],
    )
    assert.equal((await row(a.id)).version, 1, 'the job itself is unchanged')
    assert.deepEqual(
      await (await add(a.id, ops, { key, body: { item: ia, scope: 'Replace pads' } })).json(),
      receipt,
      'replay',
    )
    await refuse(
      await add(a.id, ops, { key, body: { item: ia, scope: 'other' } }),
      409,
      'IDEMPOTENCY_CONFLICT',
    )
    await refuse(await add(a.id, ops, { body: { item: ia, scope: 'again' } }), 409, 'WORK_EXISTS')
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where target=$1 and action='work_order_create'`,
          [receipt.id],
        )
      ).rows[0].n,
      1,
    )
    // A cancelled order frees the item, even for a confirmed job. Workshop and due time are kept.
    await q.query(`update work_order set state='cancelled' where id=$1`, [receipt.id])
    const shop = await provider(true),
      due = new Date(Date.now() + 86400_000).toISOString()
    const again = await add(a.id, coord, { body: { item: ia, scope: 'Retry', workshop: shop, due } })
    assert.equal(again.status, 404, 'coord has no reach on this job')
    const c = await job({ coordinator: coord.id, state: 'confirmed' }),
      ic = await item(c)
    const full = await add(c.id, coord, { body: { item: ic, scope: 'Retry', workshop: shop, due } })
    assert.equal(full.status, 200)
    const fw = (await q.query('select * from work_order where id=$1', [(await full.json()).id])).rows[0]
    assert.deepEqual([fw.workshop, fw.due.toISOString(), fw.state], [shop, due, 'pending'])
    // Completed work blocks a second order; a cancelled one does not.
    const done = await work(c, 'completed', [['pass', false, 1]])
    assert.equal(await stateOf(done), 'completed')
    const id2 = (await q.query('select item from work_order where id=$1', [done])).rows[0].item
    await refuse(await add(c.id, coord, { body: { item: id2, scope: 'x' } }), 409, 'WORK_EXISTS')
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run(
      'delete from audit_event where action=$1 and target in (select id from work_order where job=any($2))',
      ['work_order_create', L.jobs],
    )
    await run('delete from qc_report where id=any($1)', [L.qcs])
    await run('delete from submission where id=any($1)', [L.subs])
    await run('delete from work_order where job=any($1)', [L.jobs])
    await run('delete from provider where id=any($1)', [L.providers])
    await run('delete from request_item where id=any($1)', [L.items])
    await run('delete from job where id=any($1)', [L.jobs])
    await run('delete from custody where id=any($1)', [L.custody])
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
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
