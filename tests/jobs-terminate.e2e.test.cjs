require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('jobs terminate: a confirmed or active job is stopped', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'jt' + randomBytes(4).toString('hex'),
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
      quotes: [],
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
    const ops = await account('staff', [['post_jobs_id_terminate', 'organization']]),
      coord = await account('staff', [['post_jobs_id_terminate', 'own']]),
      other = await account('staff', [['post_jobs_id_terminate', 'own']]),
      nobody = await account('staff'),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/jobs'
    const term = (id, u, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(`${url}/${id}/terminate`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
          ...(o.match === null ? {} : { 'if-match': `"${o.match ?? 1}"` }),
        },
        body: JSON.stringify(o.body ?? { reason: 'customer left' }),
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

    const quote = async (j, state) => {
      const id = randomUUID()
      L.quotes.push(id)
      await q.query(
        `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state) values($1,$2,$3,1,'repair',$4,now()+interval '1 day','t','EGP',0,0,0,0,0,0,0,0,$5)`,
        [id, j.id, 'Q' + randomBytes(5).toString('hex'), policy, state],
      )
      return id
    }
    const stateOf = async (table, id) =>
      (await q.query(`select state from ${table} where id=$1`, [id])).rows[0].state

    // Access and shape.
    const a = await job()
    assert.equal((await term(a.id, null)).status, 401)
    for (const u of [cust, nobody]) assert.equal((await term(a.id, u)).status, 403)
    assert.equal((await term(a.id, ops, { nokey: true })).status, 400)
    assert.equal((await term(a.id, ops, { match: null })).status, 400)
    assert.equal((await term('nope', ops)).status, 400)
    for (const body of [{}, { reason: '' }, { reason: '  ' }, { reason: 'x', y: 1 }, { reason: 5 }])
      assert.equal((await term(a.id, ops, { body })).status, 400)
    await refuse(await term(randomUUID(), ops), 404, 'NOT_FOUND')
    await refuse(await term(a.id, other), 404, 'NOT_FOUND')
    await refuse(await term(a.id, ops, { match: 4 }), 412, 'STALE_VERSION')
    for (const state of ['ready', 'released', 'closed', 'terminated'])
      await refuse(await term((await job({ state })).id, ops), 409, 'NOT_TERMINABLE')
    assert.equal((await row(a.id)).state, 'active', 'a refusal changes nothing')

    // An active job: unfinished work stops, finished work and settled quotes stay.
    const good = await job({ coordinator: coord.id })
    const wDone = await work(good, 'completed', [['pass', false, 1]]),
      wRun = await work(good, 'in_progress'),
      wAuth = await work(good, 'authorized'),
      wPend = await work(good, 'pending'),
      wCan = await work(good, 'cancelled')
    const qs = {}
    for (const st of ['draft', 'review', 'published', 'approved', 'accepted', 'declined'])
      qs[st] = await quote(good, st)
    const key = randomUUID()
    const ok = await term(good.id, coord, { key, body: { reason: '  Customer withdrew ' } })
    assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
    const receipt = await ok.json()
    assert.deepEqual(
      [receipt.id, receipt.version, receipt.state, receipt.related],
      [good.id, 2, 'terminated', [good.req]],
    )
    assert.equal(ok.headers.get('etag'), '"2"')
    const after = await row(good.id)
    assert.deepEqual([after.state, after.version, after.closed_at], ['terminated', 2, null])
    const ws = {}
    for (const [k, id] of Object.entries({ wDone, wRun, wAuth, wPend, wCan }))
      ws[k] = await stateOf('work_order', id)
    assert.deepEqual(ws, {
      wDone: 'completed',
      wRun: 'cancelled',
      wAuth: 'cancelled',
      wPend: 'cancelled',
      wCan: 'cancelled',
    })
    const qstate = {}
    for (const [k, id] of Object.entries(qs)) qstate[k] = await stateOf('quotation', id)
    assert.deepEqual(qstate, {
      draft: 'invalidated',
      review: 'invalidated',
      published: 'invalidated',
      approved: 'approved',
      accepted: 'accepted',
      declined: 'declined',
    })
    const au = (
      await q.query(
        `select actor,reason,before_data,after_data from audit_event where target=$1 and action='job_terminate'`,
        [good.id],
      )
    ).rows
    assert.equal(au.length, 1)
    assert.deepEqual(
      [au[0].reason, au[0].before_data, au[0].after_data],
      ['Customer withdrew', { state: 'active', version: 1 }, { state: 'terminated' }],
    )
    assert.deepEqual(
      await (await term(good.id, coord, { key, body: { reason: ' Customer withdrew' } })).json(),
      receipt,
      'replay',
    )
    await refuse(
      await term(good.id, coord, { key, body: { reason: 'other' } }),
      409,
      'IDEMPOTENCY_CONFLICT',
    )
    await refuse(await term(good.id, coord, { match: 2 }), 409, 'NOT_TERMINABLE')
    // A confirmed job can be stopped too.
    const early = await job({ state: 'confirmed' })
    assert.equal((await term(early.id, ops)).status, 200)
    assert.equal((await row(early.id)).state, 'terminated')
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where target=any($1)', [L.jobs])
    await run('delete from quotation where id=any($1)', [L.quotes])
    await run('delete from qc_report where id=any($1)', [L.qcs])
    await run('delete from submission where id=any($1)', [L.subs])
    await run('delete from work_order where id=any($1)', [L.works])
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
