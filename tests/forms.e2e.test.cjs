require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('forms: pinned submissions, restricted forms, and linking', { timeout: 90000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'fm' + randomUUID().slice(0, 8)
  const base = randomUUID(),
    other = randomUUID(),
    roles = { org: randomUUID(), asg: randomUUID(), dept: randomUUID(), none: randomUUID() },
    made = [],
    staffIds = [],
    customers = [],
    keys = [],
    L = {
      lookups: [],
      templates: [],
      policies: [],
      services: [],
      questions: [],
      requests: [],
      items: [],
    }
  let app,
    n = 0
  const account = async (name, kind = 'staff', dept = base) => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID(),
      customer = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : `${name}-${tag}`,
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
    ])
    if (kind === 'customer') {
      customers.push(customer)
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
        [customer, p],
      )
    } else {
      staffIds.push(staff)
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, dept],
      )
    }
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, staff, customer }
  }
  const lookup = async (family) => {
    const id = randomUUID()
    L.lookups.push(id)
    await q.query(
      `insert into lookup(id,family,code,label_en,label_ar,active) values($1,$2,$3,'x','x',true)`,
      [id, family, 'c' + id.slice(0, 8)],
    )
    return id
  }
  const template = async (kind, state = 'published') => {
    const id = randomUUID()
    L.templates.push(id)
    await q.query(`insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}',$4)`, [
      id,
      kind,
      't' + id.slice(0, 8),
      state,
    ])
    return id
  }
  const question = async (tpl, kind, o = {}) => {
    const id = randomUUID()
    L.questions.push(id)
    await q.query(
      `insert into question(id,template,code,position,label_en,label_ar,kind,required,options,critical) values($1,$2,$3,$4,'q','q',$5,$6,$7,false)`,
      [
        id,
        tpl,
        'q' + id.slice(0, 8),
        n++,
        kind,
        o.required ?? false,
        o.options ? JSON.stringify(o.options) : null,
      ],
    )
    return id
  }
  let cat
  const service = async (intake, diagnosis, qc) => {
    const id = randomUUID(),
      pol = randomUUID()
    L.services.push(id)
    L.policies.push(pol)
    await q.query(
      `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','approved')`,
      [pol, 'f' + pol.slice(0, 8)],
    )
    await q.query(
      `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,diagnosis,qc,pricing,active)
 values($1,$2,1,$3,'T','T','d','d','emergency','["roadside"]','review',$4,$5,$6,$7,$8,true)`,
      [id, 's' + id.slice(0, 8), cat, await template('workflow'), intake, diagnosis, qc, pol],
    )
    return id
  }
  const give = (u, role) =>
    q.query(`insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`, [
      randomUUID(),
      u.staff,
      role,
    ])
  try {
    await q.connect()
    for (const [id, code] of [
      [base, 'b'],
      [other, 'o'],
    ])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [id, tag + code],
      )
    for (const id of Object.values(roles))
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        id,
        `r${n++}-${tag}`,
      ])
    for (const op of ['post_forms', 'post_forms_id_link'])
      for (const [role, scope] of [
        [roles.org, 'organization'],
        [roles.asg, 'assigned'],
        [roles.dept, 'department'],
      ])
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
          [randomUUID(), role, op, scope],
        )
    const admin = await account('admin'),
      tech = await account('tech'),
      mate = await account('mate', 'staff', other),
      nobody = await account('nobody'),
      custA = await account('ca', 'customer'),
      custB = await account('cb', 'customer')
    await give(admin, roles.org)
    await give(tech, roles.asg)
    await give(mate, roles.dept)
    await give(nobody, roles.none)

    cat = await lookup('category')
    const make = await lookup('make'),
      model = await lookup('model'),
      vehicle = randomUUID(),
      custody = randomUUID()
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),'held')`, [
      custody,
      vehicle,
    ])
    // Templates and services: S has intake, diagnosis and QC. S2 has another intake. Tfree belongs to nothing.
    const T1 = await template('intake'),
      Td = await template('diagnosis'),
      Tq = await template('qc'),
      T2 = await template('intake'),
      Tc = await template('condition'),
      Tfree = await template('intake'),
      Tdraft = await template('intake', 'draft')
    const q1 = await question(T1, 'text', { required: true }),
      q2 = await question(T1, 'choice', { options: ['x', 'y'] }),
      q3 = await question(T1, 'location'),
      q4 = await question(T1, 'photo'),
      q5 = await question(T1, 'number'),
      q6 = await question(T1, 'boolean'),
      q7 = await question(T1, 'date')
    const d1 = await question(Td, 'text', { required: true }),
      c1 = await question(Tc, 'text'),
      qq1 = await question(Tq, 'text'),
      f1 = await question(Tfree, 'text'),
      x1 = await question(T2, 'text')
    await question(Tdraft, 'text')
    const S = await service(T1, Td, Tq),
      S2 = await service(T2, null, Tq)
    await service(Tfree, null, Tq)

    // Request A belongs to customer A and has both services. Request B belongs to customer B.
    const request = async (owner, services) => {
      const id = randomUUID()
      L.requests.push(id)
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','undecided','fees')`,
        [id, 'R' + randomUUID().slice(0, 12), owner, vehicle],
      )
      const items = []
      for (const s of services) {
        const it = randomUUID()
        L.items.push(it)
        items.push(it)
        await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [it, id, s])
      }
      return { id, items }
    }
    const rA = await request(custA.customer, [S, S2]),
      rB = await request(custB.customer, [S])
    const job = async (r) => {
      const id = randomUUID()
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,'active')`,
        [id, 'J' + randomUUID().slice(0, 12), r.id, vehicle, admin.staff],
      )
      return id
    }
    const jA = await job(rA),
      jB = await job(rB)
    const work = async (j, item) => {
      const id = randomUUID()
      await q.query(
        `insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s','in_progress')`,
        [id, 'W' + randomUUID().slice(0, 12), j, item],
      )
      return id
    }
    const wA = await work(jA, rA.items[0]),
      wB = await work(jB, rB.items[0])
    const handover = async (j) => {
      const id = randomUUID()
      await q.query(
        `insert into handover(id,custody,job,kind,from_party,to_party,location,captured,state) values($1,$2,$3,'pickup','a','b','l',now(),'draft')`,
        [id, custody, j],
      )
      return id
    }
    const hA = await handover(jA),
      hB = await handover(jA)
    // The assignee owns a task on request A. The other department has a task on request A too.
    const task = (dept, owner, request) =>
      q.query(
        `insert into task(id,department,role,request,kind,target_type,target,owner,claimed,state) values($1,$2,$3,$4,'k','t',$5,$6,$7,$8)`,
        [
          randomUUID(),
          dept,
          roles.none,
          request,
          randomUUID(),
          owner,
          owner ? new Date() : null,
          owner ? 'claimed' : 'queued',
        ],
      )
    await task(base, tech.staff, rA.id)
    await task(other, null, rA.id)

    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/forms'
    const call = async (path, body, who, o = {}) => {
      const key = o.key ?? randomUUID()
      if (!o.nokey) keys.push(key)
      return fetch(url + path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(who ? { authorization: 'Bearer ' + who.token } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
          ...(o.match ? { 'if-match': o.match } : {}),
        },
        body: JSON.stringify(body),
      })
    }
    const now = () => new Date().toISOString()
    const intake = (extra = {}) => ({
      template: T1,
      request: rA.id,
      captured: now(),
      answers: [{ question: q1, status: 'answered', value: { value: 'hello' } }],
      ...extra,
    })
    const code = async (r, s) => {
      assert.equal(r.status, s, await r.clone().text())
      return r.json()
    }

    // Authentication and shape.
    assert.equal((await call('', intake())).status, 401)
    assert.equal((await call('', intake(), nobody)).status, 403, 'a role with no grant')
    for (const bad of [
      null,
      {},
      intake({ extra: 1 }),
      intake({ answers: [] }),
      intake({ captured: 'yesterday' }),
      intake({ template: 'x' }),
      intake({ answers: [{ question: q1, status: 'answered' }] }),
      intake({ answers: [{ question: q1, status: 'unknown', value: { value: 'a' } }] }),
      intake({
        answers: [
          { question: q1, status: 'na' },
          { question: q1, status: 'na' },
        ],
      }),
      intake({ answers: [{ question: q1, status: 'answered', value: { value: 'a', code: 'b' } }] }),
      intake({ answers: [{ question: q1, status: 'answered', value: { value: null } }] }),
    ])
      assert.equal((await call('', bad, custA)).status, 400, JSON.stringify(bad).slice(0, 80))
    assert.equal((await call('', intake(), custA, { nokey: true })).status, 400)

    // Refusals do not spend the key.
    const key = randomUUID()
    const refuse = async (body, who, status, why) => {
      const r = await call('', body, who, { key })
      assert.equal(r.status, status, why + ' ' + (await r.clone().text()))
      return (await r.json()).code
    }
    assert.equal(
      await refuse(intake({ template: randomUUID() }), custA, 422, 'unknown template'),
      'UNKNOWN_TEMPLATE',
    )
    assert.equal(await refuse(intake({ template: Tdraft }), custA, 422, 'draft'), 'UNKNOWN_TEMPLATE')
    assert.equal(
      await refuse(intake({ request: rB.id }), custA, 404, 'someone else request'),
      'NOT_FOUND',
    )
    assert.equal(
      await refuse(intake({ request: randomUUID() }), custA, 404, 'no such request'),
      'NOT_FOUND',
    )
    assert.equal(
      await refuse(
        { ...intake(), template: Td, work: wA, request: undefined },
        custA,
        403,
        'restricted',
      ),
      'FORM_RESTRICTED',
    )
    assert.equal(
      await refuse(intake({ work: wA }), custA, 403, 'customer work context'),
      'FORM_RESTRICTED',
    )
    assert.equal(
      await refuse(intake({ request: undefined }), admin, 422, 'needs request'),
      'CONTEXT_REQUIRED',
    )
    assert.equal(
      await refuse(intake({ template: Tfree }), custA, 422, 'not pinned'),
      'TEMPLATE_MISMATCH',
    )
    assert.equal(
      await refuse(
        intake({ captured: new Date(Date.now() + 3600e3).toISOString() }),
        custA,
        422,
        'future',
      ),
      'CAPTURED_IN_FUTURE',
    )
    const bads = [
      [{ question: q2, status: 'na' }],
      [{ question: q1, status: 'answered', value: { value: 5 } }],
      [
        { question: q1, status: 'answered', value: { value: 'a' } },
        { question: q2, status: 'answered', value: { code: 'z' } },
      ],
      [
        { question: q1, status: 'answered', value: { value: 'a' } },
        { question: q3, status: 'answered', value: { value: 'a' } },
      ],
      [
        { question: q1, status: 'answered', value: { value: 'a' } },
        { question: q4, status: 'answered', value: { code: 'a' } },
      ],
      [
        { question: q1, status: 'answered', value: { value: 'a' } },
        { question: q5, status: 'answered', value: { value: 'a' } },
      ],
      [
        { question: q1, status: 'answered', value: { value: 'a' } },
        { question: q6, status: 'answered', value: { value: 'a' } },
      ],
      [
        { question: q1, status: 'answered', value: { value: 'a' } },
        { question: q7, status: 'answered', value: { value: 'tomorrow' } },
      ],
      [
        { question: q1, status: 'answered', value: { value: 'a' } },
        { question: d1, status: 'na' },
      ],
    ]
    for (const answers of bads)
      assert.equal(
        await refuse(intake({ answers }), custA, 422, JSON.stringify(answers).slice(0, 90)),
        'INVALID_ANSWERS',
      )
    assert.equal(
      await q.query('select 1 from dedup where key=$1', [key]).then((r) => r.rowCount),
      0,
      'no key spent',
    )

    // A customer submits an intake form for their own request. Every type of answer.
    const full = intake({
      answers: [
        { question: q1, status: 'answered', value: { value: 'engine noise' }, note: 'since Monday' },
        { question: q2, status: 'answered', value: { code: 'y' } },
        { question: q3, status: 'answered', value: { lat: 30.04, lon: 31.23, address: 'Cairo' } },
        { question: q4, status: 'answered', value: { asset_ids: [randomUUID()] } },
        { question: q5, status: 'answered', value: { value: 42 } },
        { question: q6, status: 'unknown' },
        { question: q7, status: 'answered', value: { value: '2026-12-19' } },
      ],
    })
    const k1 = randomUUID()
    const r1 = await call('', full, custA, { key: k1 })
    const sA = await code(r1, 200)
    assert.equal(sA.version, 1)
    assert.equal(sA.state, 'submitted')
    assert.equal(r1.headers.get('etag'), '"1"')
    const row = (await q.query('select * from submission where id=$1', [sA.id])).rows[0]
    assert.deepEqual([row.template, row.request, row.author, row.work], [T1, rA.id, custA.p, null])
    const ans = (await q.query('select * from answer where submission=$1', [sA.id])).rows
    assert.equal(ans.length, 7)
    assert.equal(ans.find((a) => a.question === q6).status, 'unknown')
    assert.equal(ans.find((a) => a.question === q6).value, null)
    assert.deepEqual(ans.find((a) => a.question === q3).value, {
      lat: 30.04,
      lon: 31.23,
      address: 'Cairo',
    })
    assert.equal(ans.find((a) => a.question === q1).note, 'since Monday')
    // Replay returns the first receipt. The same key with other content conflicts.
    assert.deepEqual(await code(await call('', full, custA, { key: k1 }), 200), sA)
    assert.equal(
      (await q.query('select count(*)::int c from submission where request=$1', [rA.id])).rows[0].c,
      1,
    )
    const conflict = await call('', intake(), custA, { key: k1 })
    assert.deepEqual([conflict.status, (await conflict.json()).code], [409, 'IDEMPOTENCY_CONFLICT'])
    // The same key from another caller is another request.
    assert.equal((await call('', full, custB, { key: k1 })).status, 409)

    // Staff. Organization reaches everything. Assigned and department reach by tasks.
    const diag = (w, extra = {}) => ({
      template: Td,
      work: w,
      captured: now(),
      answers: [{ question: d1, status: 'answered', value: { value: 'worn pads' } }],
      ...extra,
    })
    await code(await call('', diag(wA), admin), 200)
    await code(await call('', diag(wA), tech), 200)
    assert.equal((await call('', diag(wB), tech)).status, 404, 'no task there')
    assert.equal((await call('', diag(wA), mate)).status, 200, 'department task is on that request')
    assert.equal((await call('', diag(wB), mate)).status, 404)
    assert.equal((await call('', diag(wA), custA)).status, 403)
    assert.equal(
      (await call('', diag(wA, { work: undefined }), admin)).status,
      422,
      'diagnosis needs a work order',
    )
    assert.equal(
      (await call('', diag(wA, { template: Tq, answers: [{ question: qq1, status: 'na' }] }), admin))
        .status,
      200,
      'qc template is pinned on the service',
    )
    assert.equal(
      (await call('', diag(wA, { template: T2, answers: [{ question: x1, status: 'na' }] }), admin))
        .status,
      422,
      'intake template needs a request',
    )
    assert.equal(
      (await call('', diag(wA, { request: rB.id }), admin)).status,
      422,
      'request and work disagree',
    )
    assert.equal((await call('', diag(wA, { handover: hB, request: rA.id }), admin)).status, 200)
    const cond = (extra = {}) => ({
      template: Tc,
      handover: hA,
      captured: now(),
      answers: [{ question: c1, status: 'na' }],
      ...extra,
    })
    const sH = await code(await call('', cond(), admin), 200)
    assert.equal((await call('', cond({ handover: undefined }), admin)).status, 422)
    assert.equal((await call('', cond(), custA)).status, 403)
    assert.equal(
      (await call('', cond({ template: Tfree, answers: [{ question: f1, status: 'na' }] }), admin))
        .status,
      422,
    )

    // Linking.
    const link = (id, body, who, version, o = {}) =>
      call('/' + id + '/link', body, who, {
        match: version === undefined ? undefined : `"${version}"`,
        ...o,
      })
    assert.equal((await link(sA.id, { item: rA.items[0] }, undefined, 1)).status, 401)
    assert.equal((await link(sA.id, { item: rA.items[0] }, custA)).status, 400, 'If-Match required')
    assert.equal((await link(sA.id, {}, custA, 1)).status, 400)
    assert.equal((await link(sA.id, { item: 'x' }, custA, 1)).status, 400)
    assert.equal((await link(sA.id, { item: rA.items[0] }, custB, 1)).status, 404, "someone else's form")
    assert.equal((await link(sA.id, { item: rA.items[0] }, nobody, 1)).status, 403)
    assert.equal((await link(randomUUID(), { item: rA.items[0] }, custA, 1)).status, 404)
    assert.equal((await link(sA.id, { item: rA.items[0] }, custA, 7)).status, 412)
    assert.equal((await link(sA.id, { item: rB.items[0] }, custA, 1)).status, 404, "someone else's item")
    assert.equal((await link(sA.id, { item: randomUUID() }, custA, 1)).status, 404)
    assert.equal((await link(sA.id, { work: wA }, custA, 1)).status, 403, 'customers cannot link work')
    assert.equal((await link(sA.id, { handover: hA }, custA, 1)).status, 403)
    const wrongItem = await link(sA.id, { item: rA.items[1] }, custA, 1)
    assert.deepEqual([wrongItem.status, (await wrongItem.json()).code], [422, 'TEMPLATE_MISMATCH'])
    assert.equal(
      (await link(sA.id, { work: wA }, admin, 1)).status,
      422,
      'an intake form cannot be linked to work',
    )
    const lk = randomUUID()
    const l1 = await code(await link(sA.id, { item: rA.items[0] }, custA, 1, { key: lk }), 200)
    assert.deepEqual([l1.id, l1.version, l1.state], [sA.id, 1, 'linked'])
    assert.equal(
      (await q.query('select form from request_item where id=$1', [rA.items[0]])).rows[0].form,
      sA.id,
    )
    assert.deepEqual(
      await code(await link(sA.id, { item: rA.items[0] }, custA, 1, { key: lk }), 200),
      l1,
      'replay',
    )
    assert.equal(
      (await link(sA.id, { item: rA.items[0] }, custA, 1)).status,
      200,
      'linking again changes nothing',
    )
    // A second form cannot take the item.
    const sA2 = await code(await call('', intake(), custA), 200)
    const taken = await link(sA2.id, { item: rA.items[0] }, custA, 1)
    assert.deepEqual([taken.status, (await taken.json()).code], [409, 'ALREADY_LINKED'])
    // A form of another request cannot link to this item.
    const sB = await code(await call('', intake({ request: rB.id }), custB), 200)
    assert.equal((await link(sB.id, { item: rA.items[0] }, admin, 1)).status, 422)
    // Condition form: handover already set at creation. Another handover is refused.
    assert.equal((await link(sH.id, { handover: hA }, admin, 1)).status, 200)
    assert.equal((await link(sH.id, { handover: hB }, admin, 1)).status, 409)
    assert.equal((await link(sH.id, { item: rA.items[0] }, admin, 1)).status, 422)
    // Two forms racing for one free item: exactly one wins.
    const sC = [
      await code(await call('', intake(), custA), 200),
      await code(await call('', intake(), custA), 200),
    ]
    const race = await Promise.all(
      sC.map((s) => link(s.id, { item: rA.items[1] }, admin, 1).catch(() => null)),
    )
    // rA.items[1] is the S2 item, so the S intake forms do not fit it.
    assert.deepEqual(
      race.map((r) => r.status),
      [422, 422],
    )
    const sD = [
      await code(
        await call('', intake({ template: T2, answers: [{ question: x1, status: 'na' }] }), admin),
        200,
      ),
      await code(
        await call('', intake({ template: T2, answers: [{ question: x1, status: 'na' }] }), admin),
        200,
      ),
    ]
    const race2 = await Promise.all(sD.map((s) => link(s.id, { item: rA.items[1] }, admin, 1)))
    assert.deepEqual(race2.map((r) => r.status).sort(), [200, 409])
    // Reach: an assignee sees forms on their request, a department mate too, nobody else.
    assert.equal((await link(sA2.id, { item: rA.items[0] }, tech, 1)).status, 409, 'visible, but taken')
    assert.equal((await link(sB.id, { item: rB.items[0] }, tech, 1)).status, 404)
    assert.equal((await link(sB.id, { item: rB.items[0] }, mate, 1)).status, 404)
    // Auditing.
    assert.ok(
      (await q.query(`select 1 from audit_event where action='form_submit' AND target=$1`, [sA.id]))
        .rowCount === 1,
    )
    assert.ok(
      (await q.query(`select 1 from audit_event where action='form_link' AND target=$1`, [sA.id]))
        .rowCount === 1,
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const subs = (
      await q
        .query('select id from submission where template=any($1)', [L.templates])
        .catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('update request_item set form=NULL where id=any($1)', [L.items])
    await run('delete from audit_event where target=any($1)', [subs])
    await run('delete from answer where submission=any($1)', [subs])
    await run('delete from submission where id=any($1)', [subs])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from handover where job in (select id from job where request=any($1))', [
      L.requests,
    ])
    await run('delete from work_order where job in (select id from job where request=any($1))', [
      L.requests,
    ])
    await run('delete from task where department=any($1)', [[base, other]])
    await run('delete from job where request=any($1)', [L.requests])
    await run('delete from custody where vehicle in (select vehicle from request where id=any($1))', [
      L.requests,
    ])
    await run('delete from request_item where id=any($1)', [L.items])
    const veh = (
      await q
        .query('select distinct vehicle from request where id=any($1)', [L.requests])
        .catch(() => ({ rows: [] }))
    ).rows.map((r) => r.vehicle)
    await run('delete from request where id=any($1)', [L.requests])
    await run('delete from vehicle where id=any($1)', [veh])
    await run('delete from service where id=any($1)', [L.services])
    await run('delete from question where id=any($1)', [L.questions])
    await run('delete from template where id=any($1)', [L.templates])
    await run('delete from policy where id=any($1)', [L.policies])
    await run('delete from lookup where id=any($1)', [L.lookups])
    await run('delete from staff_role where role=any($1)', [Object.values(roles)])
    await run('delete from grant_rule where role=any($1)', [Object.values(roles)])
    await run('delete from role where id=any($1)', [Object.values(roles)])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from customer where id=any($1)', [customers])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=any($1)', [[base, other]])
    await q.end().catch(() => {})
  }
})
