require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('estimate inputs: route approved scope and costs to Finance', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'rp' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    deptB = randomUUID(),
    policy = randomUUID(),
    made = [],
    assets = [],
    keys = [],
    roles = [],
    providers = [],
    resources = [],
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
  const offers = [],
    parts = [],
    diags = []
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
    const tech = await account('staff', [['post_jobs_id_estimate_inputs', 'assigned']]),
      proc = await account('staff', [['post_jobs_id_estimate_inputs', 'organization']]),
      fin = await account('staff', [['get_jobs_id_estimates', 'organization']]),
      nobody = await account('staff'),
      owner = await account('customer')
    const finRoles = (await q.query('select role from staff_role where staff=$1', [fin.id])).rows.map(
      (r) => r.role,
    )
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
        [req, 'R' + req.slice(0, 12), o.vehicle ?? vehicle],
      )
      let custody = null
      if (o.custody) {
        custody = randomUUID()
        L.custody.push(custody)
        await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),$3)`, [
          custody,
          o.vehicle ?? vehicle,
          o.custody,
        ])
      }
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,custody,state) values($1,$2,$3,$4,$5,$6,$7)`,
        [
          id,
          'J' + id.slice(0, 12),
          req,
          o.vehicle ?? vehicle,
          o.coordinator ?? ops.id,
          custody,
          o.state ?? 'active',
        ],
      )
      return { id, req }
    }
    let plates = 0
    const newVehicle = async () => {
      const id = randomUUID()
      L.vehicles.push(id)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4||$5)`,
        [id, make, model, tag, ++plates],
      )
      return id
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
    const base = url.replace('/requests', '/jobs')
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
    const get = (path, u) =>
      fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const refuse2 = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const when = (mins) => new Date(Date.now() - mins * 60000).toISOString()
    const g = (r) => r.json()
    const post = (jobId, b, u, match, o = {}) => send(`/${jobId}/estimate-inputs`, b, u, { match, ...o })
    const sup = randomUUID()
    providers.push(sup)
    await q.query(
      `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,$2,'supplier',false,'+201000000005','addr','{"people":[]}','[]',true)`,
      [sup, 'pv' + tag],
    )
    const jA = await job({ coordinator: tech.id }),
      jB = await job({ coordinator: proc.id }),
      jClosed = await job({ coordinator: tech.id, state: 'closed' })
    const wA = await work(jA, 'pending'),
      wA2 = await work(jA, 'authorized'),
      wDone = await work(jA, 'completed'),
      wB = await work(jB, 'pending'),
      wClosed = await work(jClosed, 'pending')
    const diag = async (w, state) => {
      const form = randomUUID(),
        id = randomUUID()
      L.subs.push(form)
      diags.push(id)
      await q.query(`insert into submission(id,template,work,captured) values($1,$2,$3,now())`, [
        form,
        L.templates[0],
        w,
      ])
      await q.query(
        `insert into diagnosis(id,work,author,form,symptoms,findings,components,proposed,labor,severity,eta,state)
 values($1,$2,$3,$4,'s','f','[]','p',1000,'low',now()+interval '1 day',$5)`,
        [id, w, tech.id, form, state],
      )
      return id
    }
    const offer = async (w, o = {}) => {
      const pr = randomUUID(),
        id = randomUUID()
      parts.push(pr)
      offers.push(id)
      await q.query(
        `insert into part_request(id,work,description,qty,unit,specification,condition,requested_by,state) values($1,$2,'Pads',2,'set','spec','new',$3,$4)`,
        [pr, w, tech.id, o.part ?? 'sourcing'],
      )
      await q.query(
        `insert into supplier_offer(id,part,provider,cost,available,valid_until) values($1,$2,$3,5000,4,$4)`,
        [id, pr, sup, o.until === undefined ? new Date(Date.now() + 86400000).toISOString() : o.until],
      )
      return id
    }
    const dOk = await diag(wA, 'validated'),
      dDraft = await diag(wA2, 'draft'),
      dOther = await diag(wB, 'validated')
    const oOk = await offer(wA),
      oOk2 = await offer(wA),
      oOpen = await offer(wA, { until: null }),
      oStale = await offer(wA, { until: new Date(Date.now() - 1000).toISOString() }),
      oCancelled = await offer(wA, { part: 'cancelled' }),
      oOther = await offer(wB)
    const reviewers = async () =>
      (
        await q.query(`select count(*)::int n from role ro where ro.active AND ro.department IS NOT NULL
 AND exists(select 1 from grant_rule g where g.role=ro.id AND g.active AND g.operation='get_jobs_id_estimates')`)
      ).rows[0].n
    const send1 = (b, u = tech, o = {}) => post(jA.id, b, u, 1, o)
    assert.equal((await send1({ work: wA, diagnosis: dOk }, null)).status, 401)
    for (const bad of [
      [],
      {},
      { work: wA },
      { work: wA, supplier_offers: [] },
      { diagnosis: dOk },
      { work: 'x', diagnosis: dOk },
      { work: wA, diagnosis: 'x' },
      { work: wA, diagnosis: dOk, extra: 1 },
      { work: wA, supplier_offers: 'x' },
      { work: wA, supplier_offers: ['x'] },
      { work: wA, supplier_offers: [oOk, oOk] },
    ])
      assert.equal((await send1(bad)).status, 400, JSON.stringify(bad))
    assert.equal((await send1(null)).status, 400)
    assert.equal((await post(jA.id, { work: wA, diagnosis: dOk }, tech, null)).status, 400)
    assert.equal((await send1({ work: wA, diagnosis: dOk }, tech, { nokey: true })).status, 400)
    assert.equal((await post('nope', { work: wA, diagnosis: dOk }, tech, 1)).status, 400)
    for (const u of [nobody, owner])
      assert.equal((await send1({ work: wA, diagnosis: dOk }, u)).status, 403)
    await refuse2(await post(jB.id, { work: wB, diagnosis: dOther }, tech, 1), 404, 'NOT_FOUND')
    await refuse2(await post(randomUUID(), { work: wA, diagnosis: dOk }, proc, 1), 404, 'NOT_FOUND')
    await refuse2(await post(jA.id, { work: wA, diagnosis: dOk }, tech, 9), 412, 'STALE_VERSION')
    await refuse2(
      await post(jClosed.id, { work: wClosed, diagnosis: dOk }, tech, 1),
      409,
      'JOB_NOT_OPEN',
    )
    await refuse2(await send1({ work: wB, diagnosis: dOther }), 422, 'INVALID_WORK')
    await refuse2(await send1({ work: randomUUID(), diagnosis: dOk }), 422, 'INVALID_WORK')
    await refuse2(await send1({ work: wDone, diagnosis: dOk }), 409, 'WORK_CLOSED')
    await refuse2(await send1({ work: wA, diagnosis: dOther }), 422, 'INVALID_DIAGNOSIS')
    await refuse2(await send1({ work: wA, diagnosis: randomUUID() }), 422, 'INVALID_DIAGNOSIS')
    await refuse2(await send1({ work: wA2, diagnosis: dDraft }), 409, 'DIAGNOSIS_NOT_VALIDATED')
    for (const bad of [[oOther], [oStale], [oCancelled], [randomUUID()], [oOk, oOther]])
      await refuse2(await send1({ work: wA, supplier_offers: bad }, proc), 422, 'INVALID_OFFERS')
    // Nobody is set up to receive it yet, unless another test already made such a role.
    if ((await reviewers()) === 0)
      await refuse2(await send1({ work: wA, diagnosis: dOk }), 409, 'NO_REVIEWER')
    await q.query('update role set department=$1 where id=any($2)', [dept, finRoles])
    assert.equal(
      (await q.query('select count(*)::int n from task where work=any($1)', [L.works])).rows[0].n,
      0,
    )
    // Sending.
    const key = randomUUID(),
      body = { work: wA, diagnosis: dOk }
    const r1 = await send1(body, tech, { key })
    assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
    assert.equal(r1.headers.get('etag'), '"1"')
    const rec = await g(r1)
    assert.deepEqual([rec.version, rec.state, rec.related], [1, 'queued', [jA.id, wA, dOk]])
    assert.deepEqual(await g(await send1(body, tech, { key })), rec)
    await refuse2(await send1({ ...body, work: wA2 }, tech, { key }), 409, 'IDEMPOTENCY_CONFLICT')
    const t = (await q.query('select * from task where id=$1', [rec.id])).rows[0]
    assert.deepEqual(
      [t.kind, t.target_type, t.target, t.job, t.work, t.state, t.department],
      ['estimate_review', 'job', jA.id, jA.id, wA, 'queued', dept],
    )
    assert.ok(finRoles.includes(t.role))
    const aud = (
      await q.query(
        `select after_data from audit_event where action='estimate_inputs_send' and target=$1`,
        [jA.id],
      )
    ).rows
    assert.equal(aud.length, 1)
    assert.deepEqual(
      [aud[0].after_data.task, aud[0].after_data.diagnosis, aud[0].after_data.supplier_offers],
      [rec.id, dOk, []],
    )
    assert.equal((await q.query('select version from job where id=$1', [jA.id])).rows[0].version, 1)
    // Procurement sends the indicative costs; both kinds can go together, and offers without an expiry count.
    const r2 = await post(jA.id, { work: wA, supplier_offers: [oOk, oOk2, oOpen] }, proc, 1)
    assert.equal(r2.status, 200)
    const rec2 = await g(r2)
    assert.deepEqual(rec2.related, [jA.id, wA, oOk, oOk2, oOpen])
    assert.notEqual(rec2.id, rec.id)
    const r3 = await post(
      jA.id,
      {
        work: wA2,
        diagnosis: dDraft === dOk ? dOk : await diag(wA2, 'validated'),
        supplier_offers: [await offer(wA2)],
      },
      proc,
      1,
    )
    assert.equal(r3.status, 200)
    assert.equal(
      (
        await q.query(`select count(*)::int n from task where kind='estimate_review' and job=$1`, [
          jA.id,
        ])
      ).rows[0].n,
      3,
    )
    assert.equal((await post(jB.id, { work: wB, diagnosis: dOther }, proc, 1)).status, 200)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const run0 = (sql, p) => q.query(sql, p).catch(() => {})
    await run0('delete from task where work=any($1)', [L.works])
    await run0('delete from supplier_offer where id=any($1)', [offers])
    await run0('delete from part_request where id=any($1)', [parts])
    await run0('delete from diagnosis where id=any($1)', [diags])
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from reservation where resource=any($1)', [resources])
    await run('delete from resource where id=any($1)', [resources])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from task where id=any($1)', [L.tasks])
    await run(`delete from signature where handover in (select id from handover where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from tracking where vehicle=any($1)', [L.vehicles])
    await run('delete from location_authority where vehicle=any($1)', [L.vehicles])
    await run(`delete from attachment where target in (select id from handover where job in ${jobs})`, [
      L.vehicles,
    ])
    await run(`delete from handover where job in ${jobs}`, [L.vehicles])
    await run('delete from exception_record where reason=$1', ['ex' + tag])
    await run('delete from asset where id=any($1)', [assets])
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
