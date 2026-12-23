require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('qc reports: read, decide, disclose and route inspections', { timeout: 180000 }, async () => {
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
    const ops = await account('staff', [
        ['get_qc_reports', 'organization'],
        ['get_qc_reports_id', 'organization'],
        ['post_qc_reports_id_decide', 'organization'],
        ['post_qc_reports_id_disclose', 'organization'],
        ['post_qc_reports_id_route', 'organization'],
      ]),
      lim = await account('staff', [
        ['get_qc_reports', 'assigned'],
        ['get_qc_reports_id', 'assigned'],
        ['post_qc_reports_id_decide', 'assigned'],
        ['post_qc_reports_id_disclose', 'assigned'],
        ['post_qc_reports_id_route', 'assigned'],
      ]),
      insp = await account('staff', [
        ['get_qc_reports', 'organization'],
        ['get_qc_reports_id', 'organization'],
        ['post_qc_reports_id_disclose', 'organization'],
      ]),
      nobody = await account('staff'),
      cust = await account('customer')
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
    const base = url.replace('/requests', '/qc-reports')
    const call = (method, path, b, u, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(base + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(method === 'POST' && !o.nokey ? { 'idempotency-key': key } : {}),
          ...(o.match !== undefined ? { 'if-match': `"${o.match}"` } : {}),
        },
        body: b === undefined ? undefined : JSON.stringify(b),
      })
    }
    const refuse2 = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const g = (r) => r.json()
    // Operations is the role that takes corrective work.
    const opsRole = randomUUID()
    roles.push(opsRole)
    await q.query(`insert into role(id,code,label,active,department) values($1,$2,'x',true,$3)`, [
      opsRole,
      'a0' + tag,
      dept,
    ])
    await q.query(
      `insert into grant_rule(id,role,operation,scope,active) values($1,$2,'post_work_orders_id_assign','organization',true)`,
      [randomUUID(), opsRole],
    )
    const J = await job({ coordinator: lim.id }),
      JB = await job({ coordinator: nobody.id }),
      JN = await job({ coordinator: lim.id }),
      JC = await job({ coordinator: lim.id, state: 'closed' })
    await q.query('update job set owner=$2 where id=any($1)', [[J.id, JB.id, JC.id], cust.id])
    const ques = []
    for (const code of ['a', 'b']) {
      const id = randomUUID()
      ques.push(id)
      await q.query(
        `insert into question(id,template,code,position,label_en,label_ar,kind,required,critical) values($1,$2,$3,$4,'x','x','boolean',false,false)`,
        [id, L.templates[2], code, ques.length],
      )
    }
    const [qa, qb] = ques
    // A report on its own completed work order, with the given lines.
    const report = async (job, result, critical, items = [], ago = 5) => {
      const w = await work(job, 'completed', [[result, critical, ago]])
      const id = (await q.query('select id from qc_report where work=$1', [w])).rows[0].id
      for (const [criterion, res, crit] of items)
        await q.query(
          `insert into qc_item(id,report,criterion,result,critical,corrective) values($1,$2,$3,$4,$5,$6)`,
          [randomUUID(), id, criterion, res, crit, res === 'fail' ? 'Fix' : null],
        )
      return { id, w }
    }
    const rowOf = async (id) => (await q.query('select * from qc_report where id=$1', [id])).rows[0]
    const correctives = async (id) =>
      (await q.query('select * from work_order where failed_qc=$1', [id])).rows
    const tasksOf = async (w) =>
      (await q.query(`select * from task where target=$1 and kind='corrective_work'`, [w])).rows
    const decide = (id, b, match, u = ops, o = {}) =>
      call('POST', `/${id}/decide`, b, u, { match, ...o })
    const route = (id, u = ops, o = {}) => call('POST', `/${id}/route`, undefined, u, o)
    const disclose = (id, b, u = insp, o = {}) => call('POST', `/${id}/disclose`, b, u, o)

    const P = await report(J, 'pass', false, [[qa, 'pass', true]]),
      F = await report(J, 'fail', true, [[qa, 'fail', true]]),
      C = await report(J, 'conditional', false, [[qb, 'fail', false]]),
      CC = await report(J, 'conditional', true, [[qb, 'fail', true]]),
      B = await report(JB, 'pass', false, [[qa, 'pass', true]])

    // ---- Reading
    const mine = [P.id, F.id, C.id, CC.id, B.id]
    // Other tests share the database, so only our own rows are compared.
    const ids = async (qs, u = ops) =>
      (await g(await call('GET', qs, undefined, u))).items
        .map((x) => x.id)
        .filter((x) => mine.includes(x))
        .sort()
    assert.equal((await call('GET', '', undefined, null)).status, 401)
    for (const u of [nobody, cust]) assert.equal((await call('GET', '', undefined, u)).status, 403)
    for (const qs of ['?limit=0', '?work=x', '?form=1', '?reviewer=z', '?x=1', '?cursor=zz'])
      assert.equal((await call('GET', qs, undefined, ops)).status, 400, qs)
    const all = [P.id, F.id, C.id, CC.id, B.id].sort()
    assert.deepEqual(await ids(''), all)
    assert.deepEqual(await ids('?work=' + P.w), [P.id])
    assert.deepEqual(await ids('?reviewer=' + ops.id), all)
    assert.deepEqual(await ids('?reviewer=' + randomUUID()), [])
    const formP = (await rowOf(P.id)).form
    assert.deepEqual(await ids('?form=' + formP), [P.id])
    assert.deepEqual(await ids('', lim), [P.id, F.id, C.id, CC.id].sort())
    assert.deepEqual(await ids('?work=' + B.w, lim), [])
    const p1 = await g(await call('GET', '?limit=2', undefined, ops))
    assert.equal(p1.items.length, 2)
    assert.ok(p1.next_cursor)
    const p2 = await g(await call('GET', `?limit=2&cursor=${p1.next_cursor}`, undefined, ops))
    assert.equal(p2.items.length, 2)
    assert.equal(
      (await call('GET', `?work=${P.w}&cursor=${p1.next_cursor}`, undefined, ops)).status,
      400,
    )
    const one = await call('GET', '/' + F.id, undefined, lim)
    assert.equal(one.headers.get('etag'), '"1"')
    const fo = await g(one)
    assert.deepEqual(
      [fo.id, fo.version, fo.work, fo.method, fo.reviewer, fo.critical, fo.result],
      [F.id, 1, F.w, 'remote', ops.id, true, 'fail'],
    )
    assert.ok(fo.created_at && fo.updated_at && fo.decided === undefined)
    assert.equal((await call('GET', '/' + B.id, undefined, lim)).status, 404)
    assert.equal((await call('GET', '/' + randomUUID(), undefined, ops)).status, 404)
    assert.equal((await call('GET', '/nope', undefined, ops)).status, 400)
    for (const u of [nobody, cust])
      assert.equal((await call('GET', '/' + P.id, undefined, u)).status, 403)

    // ---- Deciding
    for (const bad of [undefined, {}, { result: 'draft' }, { result: 'pass', x: 1 }, []])
      assert.equal((await decide(P.id, bad, 1)).status, 400, JSON.stringify(bad))
    assert.equal((await decide(P.id, { result: 'pass' }, undefined)).status, 400)
    assert.equal((await decide(P.id, { result: 'pass' }, 1, ops, { nokey: true })).status, 400)
    assert.equal((await decide('nope', { result: 'pass' }, 1)).status, 400)
    assert.equal((await decide(P.id, { result: 'pass' }, 1, null)).status, 401)
    for (const u of [nobody, cust, insp])
      assert.equal((await decide(P.id, { result: 'pass' }, 1, u)).status, 403)
    await refuse2(await decide(B.id, { result: 'pass' }, 1, lim), 404, 'NOT_FOUND')
    await refuse2(await decide(randomUUID(), { result: 'pass' }, 1), 404, 'NOT_FOUND')
    await refuse2(await decide(P.id, { result: 'pass' }, 9), 412, 'STALE_VERSION')
    // A decision must agree with the lines.
    for (const r of ['pass', 'conditional'])
      await refuse2(await decide(F.id, { result: r }, 1), 422, 'CRITICAL_FAILURE')
    await refuse2(await decide(CC.id, { result: 'conditional' }, 1), 422, 'CRITICAL_FAILURE')
    await refuse2(await decide(C.id, { result: 'pass' }, 1), 422, 'FAILED_ITEMS')
    assert.deepEqual(
      [(await rowOf(F.id)).result, (await rowOf(C.id)).result, (await rowOf(F.id)).version],
      ['fail', 'conditional', 1],
    )
    assert.equal((await correctives(F.id)).length, 0)
    const dk = randomUUID()
    const d1 = await decide(P.id, { result: 'pass' }, 1, ops, { key: dk })
    assert.equal(d1.headers.get('etag'), '"2"')
    const dp = await g(d1)
    assert.deepEqual([dp.version, dp.state, dp.related], [2, 'pass', [P.w]])
    assert.deepEqual(await g(await decide(P.id, { result: 'pass' }, 1, ops, { key: dk })), dp)
    await refuse2(
      await decide(P.id, { result: 'fail' }, 1, ops, { key: dk }),
      409,
      'IDEMPOTENCY_CONFLICT',
    )
    const rp = await rowOf(P.id)
    assert.deepEqual([rp.result, rp.version], ['pass', 2])
    assert.ok(rp.decided)
    assert.equal(
      (
        await q.query(`select count(*)::int n from audit_event where action='qc_decide' and target=$1`, [
          P.id,
        ])
      ).rows[0].n,
      1,
    )
    // Conditional is fine with a failed ordinary line.
    assert.equal((await decide(C.id, { result: 'conditional' }, 1)).status, 200)
    // Failing a report creates the corrective order and the Operations task once.
    const fk = randomUUID()
    const f1 = await g(await decide(F.id, { result: 'fail' }, 1, ops, { key: fk }))
    assert.equal(f1.state, 'fail')
    const [corr] = await correctives(F.id)
    assert.equal((await correctives(F.id)).length, 1)
    assert.deepEqual(f1.related, [F.w, corr.id, (await tasksOf(corr.id))[0].id])
    const orig = (await q.query('select * from work_order where id=$1', [F.w])).rows[0]
    assert.deepEqual(
      [corr.correction_of, corr.failed_qc, corr.job, corr.item, corr.workshop, corr.state],
      [F.w, F.id, J.id, orig.item, orig.workshop, 'pending'],
    )
    assert.ok(corr.scope.startsWith('Corrective work after failed inspection'))
    assert.ok(corr.ref.startsWith('WO-'))
    const tasks = await tasksOf(corr.id)
    assert.equal(tasks.length, 1)
    assert.deepEqual(
      [
        tasks[0].department,
        tasks[0].role,
        tasks[0].job,
        tasks[0].work,
        tasks[0].target_type,
        tasks[0].state,
        tasks[0].request,
      ],
      [dept, opsRole, J.id, corr.id, 'work_order', 'queued', J.req],
    )
    assert.deepEqual(await g(await decide(F.id, { result: 'fail' }, 1, ops, { key: fk })), f1)
    assert.equal((await correctives(F.id)).length, 1)
    // The result is final once rework follows.
    await refuse2(await decide(F.id, { result: 'fail' }, 2), 409, 'ALREADY_ROUTED')
    // Routing returns the same pair without duplicating.
    const r1 = await g(await route(F.id))
    assert.deepEqual(r1, { corrective_work: corr.id, task: tasks[0].id })
    const rk = randomUUID()
    assert.deepEqual(await g(await route(F.id, ops, { key: rk })), r1)
    assert.deepEqual(await g(await route(F.id, ops, { key: rk })), r1)
    assert.equal((await correctives(F.id)).length + (await tasksOf(corr.id)).length, 2)

    // ---- Routing
    assert.equal((await route(P.id, null)).status, 401)
    for (const u of [nobody, cust, insp]) assert.equal((await route(P.id, u)).status, 403)
    assert.equal((await call('POST', `/${P.id}/route`, { x: 1 }, ops)).status, 400)
    assert.equal((await call('POST', `/${P.id}/route`, undefined, ops, { nokey: true })).status, 400)
    assert.equal((await route('nope')).status, 400)
    await refuse2(await route(B.id, lim), 404, 'NOT_FOUND')
    await refuse2(await route(randomUUID()), 404, 'NOT_FOUND')
    await refuse2(await route(P.id), 409, 'NOT_FAILED')
    // A report failed by the inspector alone is routed by the manager.
    const F2 = await report(J, 'fail', true, [[qa, 'fail', true]])
    assert.equal((await correctives(F2.id)).length, 0)
    const r2 = await g(await route(F2.id, lim))
    const [c2] = await correctives(F2.id)
    assert.deepEqual(r2, { corrective_work: c2.id, task: (await tasksOf(c2.id))[0].id })
    assert.deepEqual(await g(await route(F2.id)), r2)
    assert.equal((await tasksOf(c2.id)).length, 1)
    // Nobody to take the work, or a job that is over: nothing is created.
    const F3 = await report(J, 'fail', true, [[qa, 'fail', true]]),
      F4 = await report(JC, 'fail', true, [[qa, 'fail', true]])
    await q.query('update role set active=false where id=$1', [opsRole])
    await refuse2(await route(F3.id), 409, 'NO_ASSIGNEE')
    await refuse2(await decide(F3.id, { result: 'fail' }, 1), 409, 'NO_ASSIGNEE')
    await q.query('update role set active=true where id=$1', [opsRole])
    await refuse2(await route(F4.id), 409, 'JOB_NOT_OPEN')
    await refuse2(await decide(F4.id, { result: 'fail' }, 1), 409, 'JOB_NOT_OPEN')
    for (const x of [F3, F4]) {
      assert.equal((await correctives(x.id)).length, 0)
      assert.equal((await rowOf(x.id)).version, 1)
    }
    assert.equal((await route(F3.id)).status, 200)

    // ---- Disclosing
    const N = await report(J, 'conditional', false, [[qb, 'fail', false]]),
      NN = await report(JN, 'conditional', false, [[qb, 'fail', false]])
    const note = { findings: 'Small scratch on the trim' }
    for (const bad of [undefined, {}, { findings: '' }, { findings: 'x', extra: 1 }, { findings: 5 }])
      assert.equal((await disclose(N.id, bad)).status, 400, JSON.stringify(bad))
    assert.equal((await disclose(N.id, note, insp, { nokey: true })).status, 400)
    assert.equal((await disclose('nope', note)).status, 400)
    assert.equal((await disclose(N.id, note, null)).status, 401)
    for (const u of [nobody, cust]) assert.equal((await disclose(N.id, note, u)).status, 403)
    await refuse2(await disclose(B.id, note, lim), 404, 'NOT_FOUND')
    await refuse2(await disclose(randomUUID(), note), 404, 'NOT_FOUND')
    for (const x of [P, F, CC]) await refuse2(await disclose(x.id, note), 409, 'NOT_DISCLOSABLE')
    await refuse2(await disclose(NN.id, note), 422, 'NO_OWNER')
    assert.equal(
      (
        await q.query('select count(*)::int n from release_exception where report=any($1)', [
          [P.id, F.id, CC.id, NN.id],
        ])
      ).rows[0].n,
      0,
    )
    const xk = randomUUID()
    const x1 = await disclose(N.id, note, insp, { key: xk })
    assert.equal(x1.headers.get('etag'), '"1"')
    const x = await g(x1)
    assert.deepEqual([x.version, x.state, x.related], [1, 'pending', [N.id, N.w]])
    assert.deepEqual(await g(await disclose(N.id, note, insp, { key: xk })), x)
    await refuse2(
      await disclose(N.id, { findings: 'other' }, insp, { key: xk }),
      409,
      'IDEMPOTENCY_CONFLICT',
    )
    const ex = (await q.query('select * from release_exception where report=$1', [N.id])).rows
    assert.equal(ex.length, 1)
    assert.deepEqual(
      [ex[0].id, ex[0].findings, ex[0].owner, ex[0].state, ex[0].accepted],
      [x.id, note.findings, cust.id, 'pending', null],
    )
    await refuse2(await disclose(N.id, note), 409, 'EXCEPTION_EXISTS')
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where action='qc_disclose' and target=$1`,
          [N.id],
        )
      ).rows[0].n,
      1,
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from task where job=any($1)', [L.jobs])
    await run('delete from release_exception where report=any($1)', [L.qcs])
    await run('delete from work_order where failed_qc=any($1)', [L.qcs])
    await run('delete from qc_item where report=any($1)', [L.qcs])
    await run('delete from question where template=any($1)', [L.templates])
    await run('delete from release_exception where report=any($1)', [L.qcs])
    await run('delete from invoice where job=any($1)', [L.jobs])
    await run('delete from payment where job=any($1)', [L.jobs])
    await run('delete from job_hold where job=any($1)', [L.jobs])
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
