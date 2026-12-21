require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('jobs close: a released job closes after its own checks', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'jc' + randomBytes(4).toString('hex'),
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
      tasks: [],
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
    const ops = await account('staff', [['post_jobs_id_close', 'organization']]),
      coord = await account('staff', [['post_jobs_id_close', 'own']]),
      other = await account('staff', [['post_jobs_id_close', 'own']]),
      nobody = await account('staff'),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/jobs'
    const close = (id, u, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(`${url}/${id}/close`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
          ...(o.match === null ? {} : { 'if-match': `"${o.match ?? 1}"` }),
        },
        body: o.body === undefined ? undefined : JSON.stringify(o.body),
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
        [
          id,
          'J' + id.slice(0, 12),
          req,
          vehicle,
          o.coordinator ?? ops.id,
          custody,
          o.state ?? 'released',
        ],
      )
      return { id, req }
    }
    const work = async (j, state, qc) => {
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

    // Access and shape.
    const a = await job()
    assert.equal((await close(a.id, null)).status, 401)
    for (const u of [cust, nobody]) assert.equal((await close(a.id, u)).status, 403)
    assert.equal((await close(a.id, ops, { nokey: true })).status, 400)
    assert.equal((await close(a.id, ops, { match: null })).status, 400)
    assert.equal((await close('nope', ops)).status, 400)
    assert.equal((await close(a.id, ops, { body: { x: 1 } })).status, 400)
    await refuse(await close(randomUUID(), ops), 404, 'NOT_FOUND')
    await refuse(await close(a.id, other), 404, 'NOT_FOUND')
    await refuse(await close(a.id, ops, { match: 4 }), 412, 'STALE_VERSION')
    for (const state of ['confirmed', 'active', 'ready', 'closed', 'terminated'])
      await refuse(await close((await job({ state })).id, ops), 409, 'NOT_RELEASED')

    // Each check blocks the close.
    const w = await job()
    const wOpen = await work(w, 'in_progress')
    await refuse(await close(w.id, ops), 422, 'OPEN_WORK')
    await q.query(`update work_order set state='completed' where id=$1`, [wOpen])
    await refuse(await close(w.id, ops), 422, 'QC_PENDING')
    const crit = await job()
    await work(crit, 'completed', [['pass', true, 1]])
    await refuse(await close(crit.id, ops), 422, 'QC_PENDING')
    const failed = await job()
    await work(failed, 'completed', [
      ['pass', false, 10],
      ['fail', false, 1],
    ])
    await refuse(await close(failed.id, ops), 422, 'QC_PENDING')
    const draft = await job()
    await work(draft, 'completed', [['draft', false, 1]])
    await refuse(await close(draft.id, ops), 422, 'QC_PENDING')
    const held = await job()
    const hold = randomUUID()
    L.holds.push(hold)
    await q.query(
      `insert into job_hold(id,request,job,department,reason,next_action,opened) values($1,$2,$3,$4,'r','n',now())`,
      [hold, held.req, held.id, dept],
    )
    await refuse(await close(held.id, ops), 422, 'OPEN_HOLD')
    await q.query(`update job_hold set cleared=now(),cleared_by=$2 where id=$1`, [hold, ops.id])
    const billed = await job()
    const invoice = randomUUID()
    L.invoices.push(invoice)
    await q.query(
      `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state) values($1,$2,1,$3,'EGP',0,0,100,'issued')`,
      [invoice, 'I' + invoice.slice(0, 12), billed.id],
    )
    await refuse(await close(billed.id, ops), 422, 'OPEN_BALANCE')
    await q.query(`update invoice set state='settled' where id=$1`, [invoice])
    const paying = await job()
    const pay = randomUUID()
    L.payments.push(pay)
    await q.query(
      `insert into payment(id,request,job,method,amount,currency,payer,received,state) values($1,$2,$3,'cash',100,'EGP','p',now(),'pending')`,
      [pay, paying.req, paying.id],
    )
    await refuse(await close(paying.id, ops), 422, 'OPEN_BALANCE')
    const away = await job({ custody: 'held' })
    await refuse(await close(away.id, ops), 422, 'CUSTODY_OPEN')
    for (const id of [w.id, crit.id, failed.id, draft.id, held.id, billed.id, paying.id, away.id])
      assert.equal((await row(id)).state, 'released', 'a refusal changes nothing')
    assert.equal(
      (await q.query('select count(*)::int n from survey where job=any($1)', [L.jobs])).rows[0].n,
      0,
    )

    // A clean close.
    const good = await job({ coordinator: coord.id, custody: 'returned' })
    await work(good, 'completed', [
      ['fail', false, 30],
      ['conditional', false, 1],
    ])
    await work(good, 'cancelled')
    const inv = randomUUID()
    L.invoices.push(inv)
    await q.query(
      `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state) values($1,$2,1,$3,'EGP',0,0,100,'settled')`,
      [inv, 'I' + inv.slice(0, 12), good.id],
    )
    // A callback window that is already running is not restarted.
    const begins = new Date(Date.now() - 3 * 86400_000)
    await q.query(
      `insert into callback_window(id,job,begins,ends,trigger) values($1,$2,$3,$4,'handover')`,
      [randomUUID(), good.id, begins, new Date(begins.getTime() + 14 * 86400_000)],
    )
    const key = randomUUID()
    const ok = await close(good.id, coord, { key })
    assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
    const receipt = await ok.json()
    assert.deepEqual(
      [receipt.id, receipt.version, receipt.state, receipt.related],
      [good.id, 2, 'closed', [good.req]],
    )
    assert.equal(ok.headers.get('etag'), '"2"')
    const after = await row(good.id)
    assert.deepEqual([after.state, after.closed_at !== null, after.version], ['closed', true, 2])
    const sv = (await q.query('select * from survey where job=$1', [good.id])).rows
    assert.deepEqual([sv.length, sv[0].score, sv[0].responded], [1, null, null])
    const cw = (await q.query('select * from callback_window where job=$1', [good.id])).rows
    assert.deepEqual(
      [cw.length, cw[0].trigger, cw[0].begins.getTime()],
      [1, 'handover', begins.getTime()],
    )
    assert.deepEqual(await (await close(good.id, coord, { key })).json(), receipt, 'replay')
    await refuse(await close(good.id, coord, { match: 2 }), 409, 'NOT_RELEASED')
    assert.equal(
      (
        await q.query(`select count(*)::int n from audit_event where target=$1 and action='job_close'`, [
          good.id,
        ])
      ).rows[0].n,
      1,
    )
    // Without an earlier window, closing starts the 14 day callback period.
    const plain = await job()
    assert.equal((await close(plain.id, ops)).status, 200)
    const pw = (await q.query('select * from callback_window where job=$1', [plain.id])).rows[0]
    assert.equal(pw.trigger, 'closure')
    assert.equal(Math.round((pw.ends - pw.begins) / 86400_000), 14)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where target=any($1)', [L.jobs])
    await run('delete from callback_window where job=any($1)', [L.jobs])
    await run('delete from survey where job=any($1)', [L.jobs])
    await run('delete from payment where id=any($1)', [L.payments])
    await run('delete from invoice where id=any($1)', [L.invoices])
    await run('delete from job_hold where id=any($1)', [L.holds])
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
