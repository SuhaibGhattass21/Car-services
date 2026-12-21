require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('templates: drafts are checked before they freeze', { timeout: 90000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'tp' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    dead = randomUUID(),
    roles = { sa: randomUUID(), asg: randomUUID(), dept: randomUUID(), none: randomUUID() },
    made = [],
    keys = [],
    extra = { lookups: [], policies: [], services: [], requests: [], vehicles: [] }
  let app,
    n = 0
  const account = async (name, kind = 'staff') => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : `${name}-${tag}`,
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
    ])
    if (kind !== 'customer')
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, base],
      )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, staff }
  }
  const give = (u, role) =>
    q.query(`insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`, [
      randomUUID(),
      u.staff,
      role,
    ])
  try {
    await q.connect()
    for (const [id, code, active] of [
      [base, 'b', true],
      [dead, 'd', false],
    ])
      await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',$3)`, [
        id,
        tag + code,
        active,
      ])
    for (const [k, id] of Object.entries(roles))
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [id, `${k}-${tag}`])
    const grant = (role, op, scope) =>
      q.query(`insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`, [
        randomUUID(),
        role,
        op,
        scope,
      ])
    for (const op of [
      'get_templates',
      'get_templates_id',
      'get_templates_id_fields',
      'post_templates',
      'post_templates_id_publish',
      'post_templates_id_retire',
    ])
      await grant(roles.sa, op, 'organization')
    await grant(roles.asg, 'get_templates_id_fields', 'assigned')
    await grant(roles.dept, 'get_templates_id_fields', 'department')
    for (const op of ['get_templates', 'post_templates']) await grant(roles.dept, op, 'department')
    const admin = await account('admin'),
      worker = await account('worker'),
      dmate = await account('dmate'),
      outsider = await account('outsider'),
      nobody = await account('nobody'),
      cust = await account('c', 'customer')
    await give(admin, roles.sa)
    await give(worker, roles.asg)
    await give(dmate, roles.dept)
    await give(outsider, roles.asg)
    await give(nobody, roles.none)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/templates'
    const call = (path, method, u, body, o = {}) => {
      if (o.key) keys.push(o.key)
      return fetch(url + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.key ? { 'idempotency-key': o.key } : {}),
          ...(o.match ? { 'if-match': o.match } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const mk = (o = {}) => ({ kind: 'intake', code: `${tag}-${n++}`, revision: 1, rules: {}, ...o })
    const post = (body, u = admin, key = randomUUID()) => call('', 'POST', u, body, { key })
    const act = (id, what, u, version, body, key = randomUUID()) =>
      call(`/${id}/${what}`, 'POST', u, body, {
        key,
        match: version === undefined ? undefined : `"${version}"`,
      })
    const refuse = async (r, status, code) => {
      const b = await r.json()
      assert.deepEqual([r.status, b.code], [status, code], JSON.stringify(b))
      return b
    }
    const question = async (tpl, code, position, o = {}) => {
      const id = randomUUID()
      await q.query(
        `insert into question(id,template,code,position,label_en,label_ar,kind,required,options,condition,critical) values($1,$2,$3,$4,'q','س',$5,false,$6,$7,$8)`,
        [
          id,
          tpl,
          code,
          position,
          o.kind ?? 'text',
          o.options ? JSON.stringify(o.options) : null,
          o.condition ? JSON.stringify(o.condition) : null,
          o.critical ?? false,
        ],
      )
      return id
    }
    const make = async (o = {}) => (await (await post(mk(o))).json()).id
    const step = (code, o = {}) => ({
      code,
      department: base,
      predecessors: [],
      approvals: [],
      parallel: false,
      ...o,
    })

    // Access.
    assert.equal((await call('', 'GET')).status, 401)
    for (const u of [dmate, nobody, cust, worker]) {
      assert.equal((await call('', 'GET', u)).status, u === dmate ? 403 : 403)
      assert.equal((await post(mk(), u)).status, 403)
      assert.equal((await call('/' + randomUUID(), 'GET', u)).status, 403)
      assert.equal((await act(randomUUID(), 'publish', u, 1, {})).status, 403)
      assert.equal((await act(randomUUID(), 'retire', u, 1, { reason: 'x' })).status, 403)
    }
    assert.equal((await post(mk(), null)).status, 401)
    assert.equal((await call('/' + randomUUID() + '/fields', 'GET')).status, 401)

    // Validation.
    const bads = [
      null,
      {},
      mk({ extra: 1 }),
      mk({ kind: 'form' }),
      mk({ code: ' ' }),
      mk({ revision: -1 }),
      mk({ rules: null }),
      mk({ rules: { steps: [step('a')] } }), // steps belong to workflows
      mk({ kind: 'diagnosis', rules: { method: 'remote' } }),
      mk({ kind: 'intake', rules: { minimum_photos: 1 } }),
      mk({ kind: 'qc', rules: { method: 'telepathy' } }),
      mk({ kind: 'qc', rules: { minimum_photos: -1 } }),
      mk({ kind: 'qc', rules: { condition_form: 'x' } }),
      mk({ rules: { instructions_en: '' } }),
      mk({ rules: { unknown: 1 } }),
      mk({ kind: 'workflow', rules: { steps: [] } }),
      mk({ kind: 'workflow', rules: { steps: [step('a'), step('a')] } }),
      mk({ kind: 'workflow', rules: { steps: [step('a', { predecessors: ['zz'] })] } }),
      mk({ kind: 'workflow', rules: { steps: [step('a', { predecessors: ['a'] })] } }),
      mk({
        kind: 'workflow',
        rules: { steps: [step('a', { predecessors: ['b'] }), step('b', { predecessors: ['a'] })] },
      }),
      mk({ kind: 'workflow', rules: { steps: [step('a', { department: 'x' })] } }),
      mk({ kind: 'workflow', rules: { steps: [{ code: 'a', department: base }] } }),
      mk({ kind: 'workflow', rules: { steps: [step('a', { approvals: ['x', 'x'] })] } }),
    ]
    for (const bad of bads)
      assert.equal((await post(bad)).status, 400, JSON.stringify(bad).slice(0, 140))
    assert.equal((await call('', 'POST', admin, mk())).status, 400, 'key required')
    for (const bad of ['?state=live', '?limit=0', '?cursor=zz'])
      assert.equal((await call(bad, 'GET', admin)).status, 400, bad)

    // Create.
    const body = mk({ rules: { instructions_en: 'Fill in all', instructions_ar: 'املأ' } })
    const k = randomUUID()
    const r = await post(body, admin, k)
    assert.equal(r.status, 200)
    const rec = await r.json()
    assert.deepEqual([rec.version, rec.state], [1, 'draft'])
    assert.deepEqual(await (await post(body, admin, k)).json(), rec, 'replay')
    assert.equal((await post(mk(), admin, k)).status, 409)
    await refuse(await post({ ...body, rules: {} }), 409, 'DUPLICATE_TEMPLATE')
    assert.equal((await post({ ...body, revision: 2 })).status, 200)
    assert.equal((await post({ ...body, kind: 'qc' })).status, 200, 'same code under another kind')
    await refuse(
      await post(mk({ kind: 'qc', rules: { condition_form: randomUUID() } })),
      422,
      'INVALID_CONDITION_FORM',
    )
    await refuse(
      await post(mk({ kind: 'qc', rules: { condition_form: rec.id } })),
      422,
      'INVALID_CONDITION_FORM',
    )
    await refuse(
      await post(mk({ kind: 'workflow', rules: { steps: [step('a', { department: dead })] } })),
      422,
      'INVALID_DEPARTMENT',
    )
    await refuse(
      await post(mk({ kind: 'workflow', rules: { steps: [step('a', { department: randomUUID() })] } })),
      422,
      'INVALID_DEPARTMENT',
    )
    const got = await call('/' + rec.id, 'GET', admin)
    assert.equal(got.status, 200)
    assert.equal(got.headers.get('etag'), '"1"')
    assert.deepEqual((await got.json()).rules, body.rules)
    assert.equal((await call('/' + randomUUID(), 'GET', admin)).status, 404)
    assert.equal((await call('/nope', 'GET', admin)).status, 400)

    // Publish checks.
    const stale = await make()
    assert.equal((await act(stale, 'publish', admin, undefined, {})).status, 400, 'If-Match required')
    assert.equal((await act(stale, 'publish', admin, 1, { x: 1 })).status, 400, 'takes no body')
    assert.equal((await act(stale, 'publish', admin, 9, {})).status, 412)
    assert.equal((await act(randomUUID(), 'publish', admin, 1, {})).status, 404)
    const invalid = async (id, what) => {
      const b = await refuse(await act(id, 'publish', admin, 1, {}), 422, 'TEMPLATE_INVALID')
      assert.ok(b.message.includes(what), b.message)
      assert.equal(
        (await q.query('select state from template where id=$1', [id])).rows[0].state,
        'draft',
      )
    }
    await invalid(stale, 'no questions')
    await question(stale, 'q1', 0)
    const pk = randomUUID()
    const pub = await act(stale, 'publish', admin, 1, {}, pk)
    assert.equal(pub.status, 200, 'a refused publish left the key free; the draft is now fixed')
    const pubRec = await pub.json()
    assert.deepEqual([pubRec.version, pubRec.state], [2, 'published'])
    assert.deepEqual(await (await act(stale, 'publish', admin, 1, {}, pk)).json(), pubRec, 'replay')
    await refuse(await act(stale, 'publish', admin, 2, {}), 409, 'INVALID_STATE')
    // Broken drafts. Questions are added straight to the table to get past the create checks.
    const badCond = await make()
    await question(badCond, 'a', 5)
    await question(badCond, 'b', 1, { condition: { question_code: 'a', operator: 'answered' } })
    await invalid(badCond, 'depends on a missing or later question')
    const badOpt = await make()
    await question(badOpt, 'pick', 0, { kind: 'choice', options: ['x', 'y'] })
    await question(badOpt, 'why', 1, {
      condition: { question_code: 'pick', operator: 'eq', values: ['zzz'] },
    })
    await invalid(badOpt, 'option that does not exist')
    const oneOpt = await make()
    await question(oneOpt, 'pick', 0, { kind: 'choice', options: ['x'] })
    await invalid(oneOpt, 'needs options')
    const photos = await make({ kind: 'condition', rules: { minimum_photos: 2 } })
    await question(photos, 'note', 0)
    await invalid(photos, 'no photo question')
    await question(photos, 'pic', 1, { kind: 'photo' })
    assert.equal((await act(photos, 'publish', admin, 1, {})).status, 200)
    // Condition form must itself be published.
    const cf = await make({ kind: 'condition' })
    await question(cf, 'c1', 0)
    const diag = await make({ kind: 'diagnosis', rules: { condition_form: cf } })
    await question(diag, 'd1', 0)
    await invalid(diag, 'condition form is not published')
    assert.equal((await act(cf, 'publish', admin, 1, {})).status, 200)
    assert.equal((await act(diag, 'publish', admin, 1, {})).status, 200)
    // Workflows.
    const noSteps = await make({ kind: 'workflow' })
    await invalid(noSteps, 'no steps')
    const wf = await make({
      kind: 'workflow',
      rules: { steps: [step('a'), step('b', { predecessors: ['a'], approvals: ['qc'] })] },
    })
    await q.query(`update department set active=false where id=$1`, [base])
    await invalid(wf, 'department is inactive')
    await q.query(`update department set active=true where id=$1`, [base])
    assert.equal((await act(wf, 'publish', admin, 1, {})).status, 200)
    // Racing publishes: one wins.
    const racer = await make()
    await question(racer, 'q', 0)
    const res = await Promise.all([
      act(racer, 'publish', admin, 1, {}),
      act(racer, 'publish', admin, 1, {}),
    ])
    assert.deepEqual(res.map((x) => x.status).sort(), [200, 412])

    // Fields. An employee reads the fields of a frozen template for work they hold.
    const cat = randomUUID()
    extra.lookups.push(cat)
    await q.query(
      `insert into lookup(id,family,code,label_en,label_ar,active) values($1,'category',$2,'x','x',true)`,
      [cat, 'c' + cat.slice(0, 8)],
    )
    const pol = randomUUID()
    extra.policies.push(pol)
    await q.query(
      `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','draft')`,
      [pol, 'f' + tag],
    )
    const intake = await make()
    const fq = [
      await question(intake, 'i1', 0, { critical: true }),
      await question(intake, 'i2', 1, {
        kind: 'choice',
        options: ['x', 'y'],
        condition: { question_code: 'i1', operator: 'answered' },
      }),
    ]
    assert.equal((await act(intake, 'publish', admin, 1, {})).status, 200)
    const qcT = await make({ kind: 'qc', rules: { condition_form: cf } })
    await question(qcT, 'qc1', 0)
    assert.equal((await act(qcT, 'publish', admin, 1, {})).status, 200)
    const wfT = await make({ kind: 'workflow', rules: { steps: [step('s')] } })
    const service = randomUUID()
    extra.services.push(service)
    await q.query(
      `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,diagnosis,qc,pricing,active)
 values($1,$2,1,$3,'T','T','d','d','either','["tow"]','review',$4,$5,NULL,$6,$7,false)`,
      [service, tag + '-svc', cat, wfT, intake, qcT, pol],
    )
    const vehicle = randomUUID(),
      mk1 = randomUUID(),
      md1 = randomUUID()
    extra.vehicles.push(vehicle)
    extra.lookups.push(mk1, md1)
    for (const [id, f] of [
      [mk1, 'make'],
      [md1, 'model'],
    ])
      await q.query(
        `insert into lookup(id,family,code,label_en,label_ar,active) values($1,$2,$3,'x','x',true)`,
        [id, f, f + id.slice(0, 8)],
      )
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, mk1, md1, tag],
    )
    const request = randomUUID()
    extra.requests.push(request)
    await q.query(
      `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,NULL,'+201000000001','G','otp',$3,'app','scheduled',false,'x','addr','undecided','fees')`,
      [request, 'R' + randomUUID().slice(0, 12), vehicle],
    )
    await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
      randomUUID(),
      request,
      service,
    ])
    const task = (dept, owner, state) =>
      q.query(
        `insert into task(id,department,role,request,kind,target_type,target,owner,claimed,state) values($1,$2,$3,$4,'k','t',$5,$6,$7,$8)`,
        [randomUUID(), dept, roles.none, request, randomUUID(), owner, owner ? new Date() : null, state],
      )
    await task(base, worker.staff, 'claimed')
    const fields = (id, u, qs = '') => call(`/${id}/fields${qs}`, 'GET', u)
    const wk = await fields(intake, worker)
    assert.equal(wk.status, 200)
    assert.equal(wk.headers.get('cache-control'), 'no-store')
    const wkBody = await wk.json()
    assert.deepEqual(wkBody.items.map((x) => x.id).sort(), [...fq].sort())
    const choice = wkBody.items.find((x) => x.kind === 'choice')
    assert.deepEqual(Object.keys(choice).sort(), [
      'code',
      'condition',
      'critical',
      'id',
      'kind',
      'label_ar',
      'label_en',
      'options',
      'position',
      'required',
    ])
    assert.equal(wkBody.items.find((x) => x.code === 'i1').critical, true, 'employees see critical')
    assert.equal('options' in wkBody.items.find((x) => x.code === 'i1'), false)
    assert.equal((await fields(qcT, worker)).status, 200, 'a QC form on the service')
    assert.equal((await fields(cf, worker)).status, 200, 'the condition form of that QC form')
    assert.equal((await fields(wfT, worker)).status, 404, 'a draft is not for employees')
    assert.equal((await fields(diag, worker)).status, 404, 'a template that is not on their work')
    assert.equal((await fields(intake, outsider)).status, 404, 'assigned scope but no task')
    assert.equal(
      (await fields(intake, dmate)).status,
      200,
      'department scope through a task in the department',
    )
    assert.equal((await fields(intake, nobody)).status, 403)
    assert.equal((await fields(intake, cust)).status, 403)
    assert.equal((await fields(wfT, admin)).status, 200, 'organization reads drafts too')
    assert.equal((await fields(randomUUID(), admin)).status, 404)
    assert.equal((await fields('nope', admin)).status, 400)
    // A finished task no longer gives access.
    await q.query(`update task set state='approved',finished=now() where request=$1`, [request])
    assert.equal((await fields(intake, worker)).status, 404)
    assert.equal((await fields(intake, dmate)).status, 404)
    // Paging.
    const pg1 = await (await fields(intake, admin, '?limit=1')).json()
    assert.equal(pg1.items.length, 1)
    assert.ok(pg1.next_cursor)
    const pg2 = await (
      await fields(intake, admin, '?limit=1&cursor=' + encodeURIComponent(pg1.next_cursor))
    ).json()
    assert.deepEqual([pg1.items[0].id, pg2.items[0].id].sort(), [...fq].sort())
    assert.equal(
      (await fields(qcT, admin, '?cursor=' + encodeURIComponent(pg1.next_cursor))).status,
      400,
      'cursor bound to its template',
    )

    // Retire. Reasons, dependencies, evidence.
    assert.equal((await act(intake, 'retire', admin, 2)).status, 400, 'reason required')
    assert.equal((await act(intake, 'retire', admin, 2, { reason: ' ' })).status, 400)
    assert.equal((await act(intake, 'retire', admin, 1, { reason: 'x' })).status, 412)
    // An inactive service does not block. An active one does.
    await q.query(`update service set active=true where id=$1`, [service])
    const used = await refuse(
      await act(intake, 'retire', admin, 2, { reason: 'old' }),
      409,
      'TEMPLATE_IN_USE',
    )
    assert.ok(used.message.includes(tag + '-svc'), used.message)
    assert.equal(
      (await q.query('select state from template where id=$1', [intake])).rows[0].state,
      'published',
    )
    const cfUse = await refuse(
      await act(cf, 'retire', admin, 2, { reason: 'old' }),
      409,
      'TEMPLATE_IN_USE',
    )
    assert.ok(cfUse.message.includes('template'), 'a published QC or diagnosis form relies on it')
    await q.query(`update service set active=false where id=$1`, [service])
    const rk = randomUUID()
    const rt = await act(intake, 'retire', admin, 2, { reason: 'superseded' }, rk)
    assert.equal(rt.status, 200)
    const rtRec = await rt.json()
    assert.deepEqual([rtRec.version, rtRec.state], [3, 'retired'])
    assert.deepEqual(
      await (await act(intake, 'retire', admin, 2, { reason: 'superseded' }, rk)).json(),
      rtRec,
      'replay',
    )
    await refuse(await act(intake, 'retire', admin, 3, { reason: 'again' }), 409, 'INVALID_STATE')
    await refuse(await act(intake, 'publish', admin, 3, {}), 409, 'INVALID_STATE')
    assert.equal((await act(rec.id, 'retire', admin, 1, { reason: 'abandoned draft' })).status, 200)
    // Published evidence stays: the questions and the answers' template are untouched.
    assert.equal(
      (await q.query('select count(*)::int c from question where template=$1', [intake])).rows[0].c,
      2,
    )
    assert.deepEqual(
      (
        await q.query(`select reason from audit_event where action='template_retire' AND target=$1`, [
          intake,
        ])
      ).rows.map((x) => x.reason),
      ['superseded'],
    )

    // Listing.
    const ids = async (qs) => (await (await call(qs, 'GET', admin)).json()).items.map((x) => x.id)
    assert.ok((await ids('?state=retired&limit=100')).includes(intake))
    assert.ok(!(await ids('?state=published&limit=100')).includes(intake))
    assert.ok((await ids('?state=draft&limit=100')).includes(noSteps))
    const lp = await (await call('?state=draft&limit=1', 'GET', admin)).json()
    assert.ok(lp.next_cursor)
    assert.equal(
      (await call('?state=retired&cursor=' + encodeURIComponent(lp.next_cursor), 'GET', admin)).status,
      400,
    )

    // Grants are live.
    await q.query(
      `update grant_rule set active=false where role=$1 AND operation='post_templates_id_publish'`,
      [roles.sa],
    )
    const fresh = await make()
    assert.equal((await act(fresh, 'publish', admin, 1, {})).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const ids = (
      await q
        .query(`select id from template where code like $1`, [tag + '%'])
        .catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where target=any($1) OR actor=any($2)', [ids, made])
    await run('delete from task where department=any($1)', [[base, dead]])
    await run('delete from request_item where request=any($1)', [extra.requests])
    await run('delete from request where id=any($1)', [extra.requests])
    await run('delete from vehicle where id=any($1)', [extra.vehicles])
    await run('delete from service where id=any($1)', [extra.services])
    await run('delete from policy where id=any($1)', [extra.policies])
    await run('delete from question where template=any($1)', [ids])
    await run('delete from template where id=any($1)', [ids])
    await run('delete from lookup where id=any($1)', [extra.lookups])
    await run('delete from staff_role where role=any($1)', [Object.values(roles)])
    await run('delete from grant_rule where role=any($1)', [Object.values(roles)])
    await run('delete from role where id=any($1)', [Object.values(roles)])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=any($1)', [[base, dead]])
    await q.end().catch(() => {})
  }
})
