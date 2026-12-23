require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('work order qc: independent inspections and their results', { timeout: 180000 }, async () => {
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
    const rev = await account('staff', [
        ['post_work_orders_id_qc', 'organization'],
        ['get_work_orders_id_qc_result', 'organization'],
      ]),
      rev2 = await account('staff', [['post_work_orders_id_qc', 'organization']]),
      lim = await account('staff', [
        ['post_work_orders_id_qc', 'assigned'],
        ['get_work_orders_id_qc_result', 'assigned'],
      ]),
      reader = await account('staff', [['get_work_orders_id_qc_result', 'organization']]),
      nobody = await account('staff'),
      cust = await account('customer')
    const ops = rev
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
    const base = url.replace('/requests', '/work-orders')
    const call = (method, path, b, u, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(base + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(method === 'POST' && !o.nokey ? { 'idempotency-key': key } : {}),
        },
        body: b === undefined ? undefined : JSON.stringify(b),
      })
    }
    const refuse2 = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const assetOf = async (o = {}) => {
      const id = randomUUID()
      assets.push(id)
      await q.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/jpeg',10,'x',$4)`,
        [id, o.owner ?? rev.p, 'ek/' + id, o.state ?? 'clean'],
      )
      return id
    }
    const J = await job({ coordinator: lim.id }),
      JB = await job({ coordinator: nobody.id })
    const w1 = await work(J, 'in_progress', []),
      wB = await work(JB, 'in_progress', []),
      wPend = await work(J, 'pending', []),
      wCx = await work(J, 'cancelled', []),
      wDone = await work(J, 'completed', []),
      wOther = await work(J, 'in_progress', []),
      wInd = await work(J, 'in_progress', [])
    // The qc template has one critical question, one required one and one optional one.
    const tpl = L.templates[2]
    const ques = []
    for (const [code, required, critical] of [
      ['a', true, true],
      ['b', true, false],
      ['c', false, false],
    ]) {
      const id = randomUUID()
      ques.push(id)
      await q.query(
        `insert into question(id,template,code,position,label_en,label_ar,kind,required,critical) values($1,$2,$3,$4,'x','x','boolean',$5,$6)`,
        [id, tpl, code, ques.length, required, critical],
      )
    }
    const [qa, qb, qc] = ques
    const form = async (w, template = tpl) => {
      const id = randomUUID()
      L.subs.push(id)
      await q.query(`insert into submission(id,template,work,captured) values($1,$2,$3,now())`, [
        id,
        template,
        w,
      ])
      return id
    }
    const chk = (criterion, result = 'pass', extra = {}) => ({
      criterion,
      result,
      ...(result === 'fail' ? { corrective: 'Redo it' } : {}),
      ...extra,
    })
    const body = async (w, o = {}) => ({
      form: await form(w),
      method: 'physical',
      findings: 'Checked',
      items: [chk(qa), chk(qb)],
      ...o,
    })
    const rec = (w, b, u = rev, o = {}) => call('POST', `/${w}/qc`, b, u, o)
    const reports = async (w) =>
      (await q.query('select * from qc_report where work=$1 order by created_at', [w])).rows
    const g = (r) => r.json()

    // Validation and access
    const ok = await body(w1)
    assert.equal((await rec(w1, ok, null)).status, 401)
    for (const bad of [
      undefined,
      [],
      {},
      { ...ok, extra: 1 },
      { ...ok, form: 'x' },
      { ...ok, form: undefined },
      { ...ok, method: 'phone' },
      { ...ok, findings: '' },
      { ...ok, findings: undefined },
      { ...ok, items: [] },
      { ...ok, items: 'x' },
      { ...ok, items: [chk(qa), chk(qa)] },
      { ...ok, items: [{ criterion: qa, result: 'maybe' }] },
      { ...ok, items: [{ criterion: qa, result: 'fail' }] },
      { ...ok, items: [{ criterion: 'x', result: 'pass' }] },
      { ...ok, items: [{ criterion: qa, result: 'pass', other: 1 }] },
      { ...ok, evidence: 'x' },
      { ...ok, evidence: ['x'] },
      {
        ...ok,
        evidence: [randomUUID(), randomUUID()].concat([]).slice(0, 1).concat([]).length ? [1] : [],
      },
    ])
      assert.equal((await rec(w1, bad)).status, 400, JSON.stringify(bad))
    const dup = randomUUID()
    assert.equal((await rec(w1, { ...ok, evidence: [dup, dup] })).status, 400)
    assert.equal((await rec(w1, ok, rev, { nokey: true })).status, 400)
    assert.equal((await rec('nope', ok)).status, 400)
    for (const u of [nobody, cust, reader]) assert.equal((await rec(w1, ok, u)).status, 403)
    await refuse2(await rec(wB, await body(wB), lim), 404, 'NOT_FOUND')
    await refuse2(await rec(randomUUID(), ok), 404, 'NOT_FOUND')

    // Refusals leave nothing behind
    for (const w of [wPend, wCx]) await refuse2(await rec(w, await body(w)), 409, 'WORK_NOT_REVIEWABLE')
    await refuse2(await rec(w1, await body(w1, { form: await form(wOther) })), 422, 'INVALID_FORM')
    await refuse2(
      await rec(w1, await body(w1, { form: await form(w1, L.templates[0]) })),
      422,
      'INVALID_FORM',
    )
    await refuse2(await rec(w1, await body(w1, { form: randomUUID() })), 422, 'INVALID_FORM')
    await refuse2(
      await rec(w1, await body(w1, { items: [chk(qa), chk(qb), chk(randomUUID())] })),
      422,
      'INVALID_ITEM',
    )
    await refuse2(await rec(w1, await body(w1, { items: [chk(qa)] })), 422, 'CHECKLIST_INCOMPLETE')
    await refuse2(
      await rec(w1, await body(w1, { items: [chk(qb), chk(qc)] })),
      422,
      'CHECKLIST_INCOMPLETE',
    )
    for (const ev of [
      await assetOf({ state: 'pending' }),
      await assetOf({ owner: nobody.p }),
      randomUUID(),
    ])
      await refuse2(await rec(w1, await body(w1, { evidence: [ev] })), 422, 'INVALID_EVIDENCE')
    // Whoever repaired the work cannot sign it off.
    await q.query(
      `insert into repair_log(id,work,technician,performed,tests,result,completed) values($1,$2,$3,'p','t','pass',now())`,
      [randomUUID(), wInd, rev2.id],
    )
    await refuse2(await rec(wInd, await body(wInd), rev2), 409, 'NOT_INDEPENDENT')
    assert.equal(
      (await q.query('select count(*)::int n from qc_report where work=any($1)', [L.works])).rows[0].n,
      0,
    )

    // A pass
    const ev1 = await assetOf()
    const b1 = await body(w1, {
      findings: 'All good',
      evidence: [ev1],
      items: [chk(qa, 'pass', { note: 'Fine' }), chk(qb), chk(qc, 'na')],
    })
    const key = randomUUID()
    const r1 = await rec(w1, b1, rev, { key })
    assert.equal(r1.headers.get('etag'), '"1"')
    const a = await g(r1)
    assert.deepEqual([a.version, a.state, a.related], [1, 'pass', [w1, b1.form]])
    assert.deepEqual(await g(await rec(w1, b1, rev, { key })), a)
    await refuse2(await rec(w1, { ...b1, findings: 'other' }, rev, { key }), 409, 'IDEMPOTENCY_CONFLICT')
    assert.equal((await reports(w1)).length, 1)
    const ra = (await reports(w1))[0]
    assert.deepEqual(
      [ra.id, ra.form, ra.method, ra.reviewer, ra.findings, ra.critical, ra.result],
      [a.id, b1.form, 'physical', rev.id, 'All good', false, 'pass'],
    )
    assert.ok(ra.decided)
    const items = (await q.query('select * from qc_item where report=$1', [a.id])).rows
    assert.equal(items.length, 3)
    const byQ = Object.fromEntries(items.map((x) => [x.criterion, x]))
    assert.deepEqual([byQ[qa].result, byQ[qa].critical, byQ[qa].note], ['pass', true, 'Fine'])
    assert.deepEqual([byQ[qb].critical, byQ[qc].result], [false, 'na'])
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from attachment where target=$1 and asset=$2 and purpose='qc_evidence'`,
          [a.id, ev1],
        )
      ).rows[0].n,
      1,
    )
    assert.equal(
      (
        await q.query(`select count(*)::int n from audit_event where action='qc_record' and target=$1`, [
          a.id,
        ])
      ).rows[0].n,
      1,
    )
    // The form and the evidence are used up.
    await refuse2(await rec(w1, { ...b1, evidence: undefined }), 409, 'FORM_IN_USE')
    await refuse2(await rec(w1, await body(w1, { evidence: [ev1] })), 422, 'INVALID_EVIDENCE')

    // A failed critical line fails the report; a failed ordinary one only conditions it.
    const f = await g(await rec(w1, await body(w1, { items: [chk(qa, 'fail'), chk(qb)] })))
    assert.equal(f.state, 'fail')
    const c = await g(await rec(w1, await body(w1, { items: [chk(qa), chk(qb, 'fail')] }), lim))
    assert.equal(c.state, 'conditional')
    const rs = Object.fromEntries((await reports(w1)).map((x) => [x.id, x]))
    assert.deepEqual([rs[f.id].result, rs[f.id].critical], ['fail', true])
    assert.deepEqual(
      [rs[c.id].result, rs[c.id].critical, rs[c.id].reviewer],
      ['conditional', false, lim.id],
    )
    // Completed work can be inspected too.
    assert.equal((await g(await rec(wDone, await body(wDone)))).state, 'pass')

    // Reading
    const list = async (w, qs = '', u = rev) =>
      g(await call('GET', `/${w}/qc-result${qs}`, undefined, u))
    assert.equal((await call('GET', `/${w1}/qc-result`, undefined, null)).status, 401)
    for (const u of [nobody, cust])
      assert.equal((await call('GET', `/${w1}/qc-result`, undefined, u)).status, 403)
    for (const qs of ['?limit=0', '?x=1', '?cursor=zz', '?updated_after=x'])
      assert.equal((await call('GET', `/${w1}/qc-result${qs}`, undefined, rev)).status, 400, qs)
    assert.equal((await call('GET', '/nope/qc-result', undefined, rev)).status, 400)
    assert.equal((await call('GET', `/${randomUUID()}/qc-result`, undefined, rev)).status, 404)
    assert.equal((await call('GET', `/${wB}/qc-result`, undefined, lim)).status, 404)
    assert.deepEqual((await list(wB, '', reader)).items, [])
    const all = await list(w1, '', reader)
    assert.deepEqual(all.items.map((x) => x.id).sort(), [a.id, f.id, c.id].sort())
    const one = all.items.find((x) => x.id === a.id)
    assert.deepEqual(
      [
        one.version,
        one.work,
        one.form,
        one.method,
        one.reviewer,
        one.findings,
        one.critical,
        one.result,
      ],
      [1, w1, b1.form, 'physical', rev.id, 'All good', false, 'pass'],
    )
    assert.ok(one.created_at && one.updated_at && one.decided)
    assert.equal(one.items.length, 3)
    const ia = one.items.find((x) => x.criterion === qa)
    assert.deepEqual([ia.result, ia.critical, ia.note], ['pass', true, 'Fine'])
    const fi = all.items.find((x) => x.id === f.id).items.find((x) => x.criterion === qa)
    assert.deepEqual([fi.result, fi.corrective], ['fail', 'Redo it'])
    assert.deepEqual((await list(w1, '', lim)).items.length, 3)
    const p1 = await list(w1, '?limit=2')
    assert.equal(p1.items.length, 2)
    assert.ok(p1.next_cursor)
    const p2 = await list(w1, `?limit=2&cursor=${p1.next_cursor}`)
    assert.deepEqual([p2.items.length, p2.next_cursor], [1, undefined])
    assert.deepEqual([...p1.items, ...p2.items].map((x) => x.id).sort(), [a.id, f.id, c.id].sort())
    assert.equal(
      (await call('GET', `/${wDone}/qc-result?cursor=${p1.next_cursor}`, undefined, rev)).status,
      400,
    )
    assert.equal(
      (await list(w1, '?updated_after=' + new Date(Date.now() + 60000).toISOString())).items.length,
      0,
    )
    assert.deepEqual((await list(wPend)).items, [])
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from attachment where target in (select id from qc_report where work=any($1))', [
      L.works,
    ])
    await run('delete from qc_item where report in (select id from qc_report where work=any($1))', [
      L.works,
    ])
    await run('delete from qc_report where work=any($1)', [L.works])
    await run('delete from repair_log where work=any($1)', [L.works])
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from diagnosis where work=any($1)', [L.works])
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
    await run('delete from question where template=any($1)', [L.templates])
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
