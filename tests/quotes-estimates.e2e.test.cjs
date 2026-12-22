require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('estimates: validated findings Finance prices a job from', { timeout: 180000 }, async () => {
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
    const fin = await account('staff', [['get_jobs_id_estimates', 'organization']]),
      narrow = await account('staff', [['get_jobs_id_estimates', 'assigned']]),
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
    const diag = async (w, state, labor = 1000) => {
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
 values($1,$2,$3,$4,'s','f','[]','p',$5,'low',now()+interval '1 day',$6)`,
        [id, w, narrow.id, form, labor, state],
      )
      return id
    }
    const jA = await job({ coordinator: narrow.id }),
      jB = await job({ coordinator: nobody.id }),
      jEmpty = await job({ coordinator: narrow.id })
    const w1 = await work(jA, 'pending'),
      w2 = await work(jA, 'authorized'),
      w3 = await work(jA, 'in_progress'),
      w4 = await work(jA, 'pending'),
      wGone = await work(jA, 'cancelled'),
      wB = await work(jB, 'pending'),
      wE = await work(jEmpty, 'pending')
    // Only validated findings of live work orders are estimates.
    const d1 = await diag(w1, 'validated', 150000),
      d2 = await diag(w2, 'validated', 0),
      d3 = await diag(w3, 'validated', 9007199254),
      dDraft = await diag(w4, 'draft'),
      dSent = await diag(w4, 'submitted'),
      dRet = await diag(w4, 'returned'),
      dRe = await diag(w4, 'reassigned'),
      dGone = await diag(wGone, 'validated'),
      dB = await diag(wB, 'validated')
    await diag(wE, 'draft')
    const ids = async (path, u = fin) => (await g(await get(path, u))).items.map((i) => i.id)
    const all = await g(await get(`/${jA.id}/estimates`, fin))
    assert.deepEqual(all.items.map((i) => i.id).sort(), [d1, d2, d3].sort())
    assert.equal(all.next_cursor, undefined)
    const one = all.items.find((i) => i.id === d1)
    assert.deepEqual(one, { id: d1, work: w1, labor: 150000, state: 'validated' })
    assert.equal(all.items.find((i) => i.id === d2).labor, 0)
    assert.equal(all.items.find((i) => i.id === d3).labor, 9007199254)
    assert.equal(typeof one.labor, 'number')
    assert.deepEqual(await ids(`/${jB.id}/estimates`), [dB])
    assert.deepEqual(await ids(`/${jEmpty.id}/estimates`), [])
    // A validated finding is still validated after it is read; anything else never shows.
    for (const d of [dDraft, dSent, dRet, dRe, dGone]) assert.ok(!all.items.some((i) => i.id === d))
    // The narrow grant sees only the jobs it reaches.
    assert.deepEqual((await ids(`/${jA.id}/estimates`, narrow)).sort(), [d1, d2, d3].sort())
    await refuse2(await get(`/${jB.id}/estimates`, narrow), 404, 'NOT_FOUND')
    await refuse2(await get(`/${randomUUID()}/estimates`, fin), 404, 'NOT_FOUND')
    assert.equal((await get(`/${jA.id}/estimates`)).status, 401)
    for (const u of [nobody, owner]) assert.equal((await get(`/${jA.id}/estimates`, u)).status, 403)
    assert.equal((await get('/nope/estimates', fin)).status, 400)
    for (const qs of ['?foo=1', '?limit=0', '?limit=101', '?updated_after=x', '?cursor=zz'])
      assert.equal((await get(`/${jA.id}/estimates${qs}`, fin)).status, 400, qs)
    // Paging, with a window and a cursor bound to its job.
    const seen = []
    let cursor = ''
    for (let n = 0; n < 6; n++) {
      const page = await g(await get(`/${jA.id}/estimates?limit=1${cursor}`, fin))
      seen.push(...page.items.map((i) => i.id))
      if (!page.next_cursor) break
      cursor = `&cursor=${encodeURIComponent(page.next_cursor)}`
    }
    assert.deepEqual([...seen].sort(), [d1, d2, d3].sort())
    assert.equal(new Set(seen).size, 3)
    const p1 = await g(await get(`/${jA.id}/estimates?limit=1`, fin))
    assert.equal(
      (await get(`/${jB.id}/estimates?limit=1&cursor=${encodeURIComponent(p1.next_cursor)}`, fin))
        .status,
      400,
    )
    await q.query(`update diagnosis set updated_at=now()-interval '2 hours' where id=$1`, [d1])
    const since = encodeURIComponent(new Date(Date.now() - 3600000).toISOString())
    assert.deepEqual((await ids(`/${jA.id}/estimates?updated_after=${since}`)).sort(), [d2, d3].sort())
    // Changing a finding changes what Finance sees.
    await q.query(`update diagnosis set state='returned' where id=$1`, [d2])
    assert.deepEqual((await ids(`/${jA.id}/estimates`)).sort(), [d1, d3].sort())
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
