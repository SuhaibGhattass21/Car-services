require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('tasks: exclusive claims, evidence, manager decisions', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'tk' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    other = randomUUID(),
    roles = {
      work: randomUUID(),
      emp: randomUUID(),
      mgr: randomUUID(),
      rmgr: randomUUID(),
      ops: randomUUID(),
      sa: randomUUID(),
      none: randomUUID(),
    },
    made = [],
    keys = [],
    tasks = [],
    staffIds = [],
    stuff = { lookups: [], requests: [], vehicles: [], templates: [], subs: [] }
  let app,
    n = 0
  const account = async (name, o = {}) => {
    const { kind = 'staff', dept = base, manager = null } = o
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
    if (kind !== 'customer') {
      staffIds.push(staff)
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active,manager)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true,$5)`,
        [staff, p, 'E' + name + tag, dept, manager],
      )
    }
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
    for (const [id, code] of [
      [base, 'a'],
      [other, 'b'],
    ])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [id, tag + code],
      )
    for (const [k, id] of Object.entries(roles))
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [id, `${k}-${tag}`])
    const grant = (role, op, scope) =>
      q.query(`insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`, [
        randomUUID(),
        role,
        op,
        scope,
      ])
    for (const op of ['get_tasks', 'get_tasks_id', 'post_tasks_id_claim', 'post_tasks_id_submit'])
      await grant(roles.emp, op, 'own')
    for (const op of [
      'get_tasks',
      'get_tasks_id',
      'post_tasks_id_route',
      'post_tasks_id_cancel',
      'post_tasks_id_reassign',
    ])
      await grant(roles.mgr, op, 'department')
    for (const op of ['get_tasks', 'get_tasks_id', 'post_tasks_id_route'])
      await grant(roles.rmgr, op, 'related')
    await grant(roles.ops, 'post_tasks_id_parallel', 'department')
    for (const op of [
      'get_tasks',
      'get_tasks_id',
      'post_tasks_id_claim',
      'post_tasks_id_submit',
      'post_tasks_id_route',
      'post_tasks_id_cancel',
      'post_tasks_id_reassign',
      'post_tasks_id_parallel',
    ])
      await grant(roles.sa, op, 'organization')
    const rm = await account('rmgr'),
      mgr = await account('mgr'),
      alice = await account('alice', { manager: rm.staff }),
      bob = await account('bob'),
      carl = await account('carl'),
      dora = await account('dora', { dept: other }),
      rival = await account('rival', { dept: other }),
      sa = await account('sa'),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    for (const u of [alice, bob, dora]) await give(u, roles.work)
    for (const u of [alice, bob, carl, dora]) await give(u, roles.emp)
    await give(mgr, roles.mgr)
    await give(mgr, roles.ops)
    await give(rival, roles.mgr)
    await give(rm, roles.rmgr)
    await give(sa, roles.sa)
    await give(sa, roles.work)
    await give(nobody, roles.none)

    // Requests give tasks something to share.
    const make = randomUUID(),
      model = randomUUID(),
      vehicle = randomUUID()
    stuff.lookups.push(make, model)
    stuff.vehicles.push(vehicle)
    for (const [id, f] of [
      [make, 'make'],
      [model, 'model'],
    ])
      await q.query(
        `insert into lookup(id,family,code,label_en,label_ar,active) values($1,$2,$3,'x','x',true)`,
        [id, f, f + id.slice(0, 8)],
      )
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const request = async () => {
      const id = randomUUID()
      stuff.requests.push(id)
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,NULL,'+201000000001','G','otp',$3,'app','scheduled',false,'x','addr','undecided','fees')`,
        [id, 'R' + randomUUID().slice(0, 12), vehicle],
      )
      return id
    }
    const R1 = await request(),
      R2 = await request()
    const mk = async (o = {}) => {
      const id = randomUUID()
      tasks.push(id)
      await q.query(
        `insert into task(id,department,role,request,kind,target_type,target,owner,claimed,state) values($1,$2,$3,$4,'k','t',$5,$6,$7,$8)`,
        [
          id,
          o.dept ?? base,
          o.role ?? roles.work,
          o.request ?? R1,
          randomUUID(),
          o.owner ?? null,
          o.owner ? new Date() : null,
          o.state ?? 'queued',
        ],
      )
      return id
    }
    const link = (a, b, mode = 'required') =>
      q.query(`insert into task_link(id,predecessor,successor,mode) values($1,$2,$3,$4)`, [
        randomUUID(),
        a,
        b,
        mode,
      ])
    const tpl = randomUUID()
    stuff.templates.push(tpl)
    await q.query(
      `insert into template(id,kind,code,revision,rules,state) values($1,'intake',$2,1,'{}','published')`,
      [tpl, 'tp' + tag],
    )
    const sub = async (author) => {
      const id = randomUUID()
      stuff.subs.push(id)
      await q.query(`insert into submission(id,template,author,captured) values($1,$2,$3,now())`, [
        id,
        tpl,
        author,
      ])
      return id
    }

    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/tasks'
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
    const act = (id, what, u, version, body, key = randomUUID()) =>
      call(`/${id}/${what}`, 'POST', u, body, {
        key,
        match: version === undefined ? undefined : `"${version}"`,
      })
    const row = async (id) => (await q.query('select * from task where id=$1', [id])).rows[0]
    const refuse = async (r, status, code) => {
      const b = await r.json()
      assert.deepEqual([r.status, b.code], [status, code], JSON.stringify(b))
    }
    const listing = async (u, qs = '') => {
      const r = await call('?limit=100' + qs, 'GET', u)
      assert.equal(r.status, 200, await r.clone().text())
      return (await r.json()).items.map((x) => x.id).filter((id) => tasks.includes(id))
    }

    // Access.
    assert.equal((await call('', 'GET')).status, 401)
    for (const u of [nobody, cust]) {
      assert.equal((await call('', 'GET', u)).status, 403)
      assert.equal((await call('/' + randomUUID(), 'GET', u)).status, 403)
      assert.equal((await act(randomUUID(), 'claim', u, undefined, {})).status, 403)
    }
    assert.equal((await act(randomUUID(), 'claim', null, undefined, {})).status, 401)
    assert.equal(
      (await act(randomUUID(), 'parallel', alice, 1, { successor: randomUUID() })).status,
      403,
    )

    // Reading follows the grant. Organization sees everything, a department its own, a person what they hold.
    const t1 = await mk(),
      t2 = await mk(),
      tOther = await mk({ dept: other }),
      held = await mk({ owner: alice.staff, state: 'claimed' })
    await link(t1, t2)
    assert.deepEqual((await listing(sa)).sort(), [t1, t2, tOther, held].sort())
    assert.deepEqual((await listing(mgr)).sort(), [t1, t2, held].sort(), 'its own department')
    assert.deepEqual(await listing(rival), [tOther])
    assert.deepEqual(await listing(alice), [held], 'work they hold')
    assert.deepEqual(await listing(rm), [held], 'related: their reports')
    assert.deepEqual(await listing(bob), [])
    assert.deepEqual(
      await listing(sa, '&state=queued&department=' + base),
      [t1, t2].sort((a, b) => 0),
    )
    assert.deepEqual(await listing(sa, '&owner=' + alice.staff), [held])
    assert.deepEqual(await listing(mgr, '&department=' + other), [], 'filters never widen')
    for (const bad of ['?state=done', '?owner=x', '?limit=0', '?cursor=zz'])
      assert.equal((await call(bad, 'GET', sa)).status, 400, bad)
    const one = await call('/' + held, 'GET', alice)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    const body1 = await one.json()
    assert.deepEqual([body1.state, body1.owner, body1.department], ['claimed', alice.staff, base])
    assert.equal('finished' in body1, false)
    assert.equal((await call('/' + t1, 'GET', alice)).status, 404, 'out of reach looks missing')
    assert.equal((await call('/' + tOther, 'GET', mgr)).status, 404)
    assert.equal((await call('/nope', 'GET', sa)).status, 400)
    const pg = await (await call('?limit=1', 'GET', sa)).json()
    assert.ok(pg.next_cursor)
    assert.equal(
      (await call('?state=queued&cursor=' + encodeURIComponent(pg.next_cursor), 'GET', sa)).status,
      400,
    )

    // Claim.
    await refuse(await act(t1, 'claim', carl, undefined, {}), 403, 'NOT_ELIGIBLE')
    assert.equal((await act(t1, 'claim', dora, undefined, {})).status, 404, 'another department')
    assert.equal((await act(randomUUID(), 'claim', alice, undefined, {})).status, 404)
    assert.equal((await act(t1, 'claim', alice, undefined, { x: 1 })).status, 400)
    await refuse(await act(t2, 'claim', alice, undefined, {}), 422, 'BLOCKED_BY_PREREQUISITE')
    assert.equal((await row(t2)).state, 'queued')
    await q.query(
      `insert into leave_request(id,staff,starts,ends,category,state) values($1,$2,now()-interval '1 hour',now()+interval '1 day','annual','approved')`,
      [randomUUID(), bob.staff],
    )
    await refuse(await act(t1, 'claim', bob, undefined, {}), 422, 'STAFF_ON_LEAVE')
    await q.query('delete from leave_request where staff=$1', [bob.staff])
    const ck = randomUUID()
    const c1 = await act(t1, 'claim', alice, undefined, {}, ck)
    assert.equal(c1.status, 200)
    const rec = await c1.json()
    assert.deepEqual([rec.version, rec.state], [2, 'claimed'])
    assert.deepEqual(await (await act(t1, 'claim', alice, undefined, {}, ck)).json(), rec, 'replay')
    assert.deepEqual([(await row(t1)).owner, (await row(t1)).state], [alice.staff, 'claimed'])
    await refuse(await act(t1, 'claim', bob, undefined, {}), 409, 'TASK_TAKEN')
    // Two claim at once: one wins.
    const race = await mk()
    const rr = await Promise.all([
      act(race, 'claim', alice, undefined, {}),
      act(race, 'claim', bob, undefined, {}),
    ])
    assert.deepEqual(rr.map((x) => x.status).sort(), [200, 409])
    // Workload: ten held tasks is the most.
    const busy = await account('busy')
    await give(busy, roles.work)
    await give(busy, roles.emp)
    for (let i = 0; i < 10; i++) await mk({ owner: busy.staff, state: 'claimed' })
    await refuse(await act(await mk(), 'claim', busy, undefined, {}), 422, 'WORKLOAD_LIMIT')
    // An ended role cannot claim.
    await q.query(`update staff_role set ends=now() where staff=$1 AND role=$2`, [bob.staff, roles.work])
    await refuse(await act(await mk(), 'claim', bob, undefined, {}), 403, 'NOT_ELIGIBLE')
    await q.query(`update staff_role set ends=NULL where staff=$1 AND role=$2`, [bob.staff, roles.work])

    // Submit: current claimant only, with evidence they wrote.
    const mine = await sub(alice.p),
      theirs = await sub(bob.p)
    assert.equal((await act(t1, 'submit', bob, 2, { result_id: mine })).status, 404, 'not the claimant')
    assert.equal((await act(t1, 'submit', alice, undefined, { result_id: mine })).status, 400)
    assert.equal((await act(t1, 'submit', alice, 2, {})).status, 400)
    assert.equal((await act(t1, 'submit', alice, 2, { result_id: 'x' })).status, 400)
    assert.equal((await act(t1, 'submit', alice, 9, { result_id: mine })).status, 412)
    await refuse(await act(t1, 'submit', alice, 2, { result_id: theirs }), 422, 'INVALID_RESULT')
    await refuse(await act(t1, 'submit', alice, 2, { result_id: randomUUID() }), 422, 'INVALID_RESULT')
    const sk = randomUUID()
    const s1 = await act(t1, 'submit', alice, 2, { result_id: mine }, sk)
    assert.equal(s1.status, 200)
    const srec = await s1.json()
    assert.deepEqual([srec.version, srec.state], [3, 'submitted'])
    assert.deepEqual(
      await (await act(t1, 'submit', alice, 2, { result_id: mine }, sk)).json(),
      srec,
      'replay',
    )
    await refuse(await act(t1, 'submit', alice, 3, { result_id: mine }), 409, 'INVALID_STATE')

    // Route: managers decide. Not on their own work, not outside their reach.
    assert.equal((await act(t1, 'route', alice, 3, { decision: 'approve' })).status, 403, 'no grant')
    assert.equal(
      (await act(t1, 'route', rival, 3, { decision: 'approve' })).status,
      404,
      'another department',
    )
    assert.equal((await act(t1, 'route', mgr, undefined, { decision: 'approve' })).status, 400)
    assert.equal((await act(t1, 'route', mgr, 3, { decision: 'maybe' })).status, 400)
    assert.equal(
      (await act(t1, 'route', mgr, 3, { decision: 'return' })).status,
      400,
      'a return needs a reason',
    )
    assert.equal((await act(t1, 'route', mgr, 9, { decision: 'approve' })).status, 412)
    assert.equal(
      (await act(held, 'route', mgr, 1, { decision: 'approve' })).status,
      409,
      'not submitted yet',
    )
    const selfT = await mk({ owner: sa.staff, state: 'submitted' })
    await refuse(await act(selfT, 'route', sa, 1, { decision: 'approve' }), 422, 'SELF_APPROVAL')
    // Return: back to the queue for correction, owner cleared.
    const rt = await act(t1, 'route', mgr, 3, { decision: 'return', reason: 'photo is blurry' })
    assert.equal(rt.status, 200)
    assert.deepEqual([(await rt.json()).state], ['returned'])
    assert.deepEqual(
      [(await row(t1)).owner, (await row(t1)).claimed, (await row(t1)).finished],
      [null, null, null],
    )
    assert.equal(
      (await q.query('select count(*)::int c from submission where id=$1', [mine])).rows[0].c,
      1,
      'evidence kept',
    )
    // A correction claim by anyone eligible, then a second submission, then approval by the direct manager.
    assert.equal((await act(t1, 'claim', bob, undefined, {})).status, 200)
    const mine2 = await sub(bob.p)
    assert.equal((await act(t1, 'submit', bob, 5, { result_id: mine2 })).status, 200)
    // Bob has no manager link to rm, so the related reach does not hold. Alice's does.
    assert.equal(
      (await act(t1, 'route', rm, 6, { decision: 'approve' })).status,
      404,
      'related reach is the reports only',
    )
    const t3 = await mk({ owner: alice.staff, state: 'submitted' })
    const ap = await act(t3, 'route', rm, 1, { decision: 'approve', reason: 'ok' })
    assert.equal(ap.status, 200)
    assert.deepEqual([(await ap.json()).state, (await row(t3)).finished !== null], ['approved', true])
    const ap1 = await act(t1, 'route', mgr, 6, { decision: 'approve' })
    assert.equal(ap1.status, 200)
    // Approving released the task that was waiting for it.
    assert.equal((await act(t2, 'claim', alice, undefined, {})).status, 200)
    assert.equal(
      (await q.query(`select reason from audit_event where action='task_route' AND target=$1`, [t3]))
        .rows[0].reason,
      'ok',
    )

    // Cancel: reason and authority. Whatever could never start goes too, approved work stays.
    const c0 = await mk(),
      c1b = await mk(),
      c2b = await mk(),
      cDone = await mk({ state: 'approved' }),
      cPar = await mk()
    await link(c0, c1b)
    await link(c1b, c2b)
    await link(c0, cDone)
    await link(c0, cPar, 'parallel')
    assert.equal((await act(c0, 'cancel', mgr, 1)).status, 400, 'reason required')
    assert.equal((await act(c0, 'cancel', mgr, 1, { reason: ' ' })).status, 400)
    assert.equal((await act(c0, 'cancel', alice, 1, { reason: 'x' })).status, 403)
    assert.equal((await act(c0, 'cancel', rival, 1, { reason: 'x' })).status, 404)
    assert.equal((await act(c0, 'cancel', mgr, 4, { reason: 'x' })).status, 412)
    const cc = await act(c0, 'cancel', mgr, 1, { reason: 'duplicate request' })
    assert.equal(cc.status, 200)
    assert.deepEqual([(await cc.json()).state], ['cancelled'])
    assert.deepEqual(
      [(await row(c1b)).state, (await row(c2b)).state],
      ['cancelled', 'cancelled'],
      'the dependent route stops',
    )
    assert.deepEqual(
      [(await row(cDone)).state, (await row(cPar)).state],
      ['approved', 'queued'],
      'approved work and parallel work stay',
    )
    await refuse(await act(c0, 'cancel', mgr, 2, { reason: 'again' }), 409, 'INVALID_STATE')
    await refuse(await act(cDone, 'cancel', mgr, 1, { reason: 'x' }), 409, 'INVALID_STATE')

    // Reassign: same department, eligible, not overloaded.
    const ra = await mk({ owner: alice.staff, state: 'claimed' })
    assert.equal(
      (await act(ra, 'reassign', mgr, 1, { staff: bob.staff })).status,
      400,
      'reason required',
    )
    assert.equal((await act(ra, 'reassign', alice, 1, { staff: bob.staff, reason: 'x' })).status, 403)
    await refuse(
      await act(ra, 'reassign', mgr, 1, { staff: carl.staff, reason: 'cover' }),
      403,
      'NOT_ELIGIBLE',
    )
    await refuse(
      await act(ra, 'reassign', mgr, 1, { staff: dora.staff, reason: 'cover' }),
      403,
      'NOT_ELIGIBLE',
    )
    await refuse(
      await act(ra, 'reassign', mgr, 1, { staff: alice.staff, reason: 'cover' }),
      422,
      'ALREADY_OWNER',
    )
    await refuse(
      await act(ra, 'reassign', mgr, 1, { staff: randomUUID(), reason: 'cover' }),
      403,
      'NOT_ELIGIBLE',
    )
    await refuse(
      await act(ra, 'reassign', mgr, 1, { staff: busy.staff, reason: 'cover' }),
      422,
      'WORKLOAD_LIMIT',
    )
    const rk = randomUUID()
    const rs = await act(ra, 'reassign', mgr, 1, { staff: bob.staff, reason: 'Alice is out' }, rk)
    assert.equal(rs.status, 200)
    assert.deepEqual([(await rs.json()).state, (await row(ra)).owner], ['claimed', bob.staff])
    assert.equal((await act(ra, 'reassign', mgr, 2, { staff: alice.staff, reason: 'back' })).status, 200)
    const queued = await mk()
    assert.equal(
      (await act(queued, 'reassign', mgr, 1, { staff: bob.staff, reason: 'assign' })).status,
      200,
      'a queued task can be handed out',
    )
    await refuse(
      await act(await mk({ state: 'submitted' }), 'reassign', mgr, 1, { staff: bob.staff, reason: 'x' }),
      409,
      'INVALID_STATE',
    )

    // Parallel: recorded, never skipping a dependency.
    const pa = await mk(),
      pb = await mk(),
      other2 = await mk({ request: R2 })
    assert.equal((await act(pa, 'parallel', alice, 1, { successor: pb })).status, 403)
    assert.equal((await act(pa, 'parallel', mgr, 1, {})).status, 400)
    assert.equal((await act(pa, 'parallel', mgr, undefined, { successor: pb })).status, 400)
    await refuse(await act(pa, 'parallel', mgr, 1, { successor: pa }), 422, 'UNKNOWN_SUCCESSOR')
    await refuse(
      await act(pa, 'parallel', mgr, 1, { successor: randomUUID() }),
      422,
      'UNKNOWN_SUCCESSOR',
    )
    await refuse(await act(pa, 'parallel', mgr, 1, { successor: other2 }), 422, 'UNRELATED_TASKS')
    await refuse(await act(pa, 'parallel', mgr, 1, { successor: cDone }), 422, 'UNKNOWN_SUCCESSOR')
    const pk = randomUUID()
    const pr = await act(pa, 'parallel', mgr, 1, { successor: pb }, pk)
    assert.equal(pr.status, 200)
    const prec = await pr.json()
    assert.deepEqual([prec.version, prec.state], [1, 'queued'])
    assert.deepEqual(
      await (await act(pa, 'parallel', mgr, 1, { successor: pb }, pk)).json(),
      prec,
      'replay',
    )
    const lk = (
      await q.query(`select mode,authorized_by from task_link where predecessor=$1 AND successor=$2`, [
        pa,
        pb,
      ])
    ).rows
    assert.deepEqual(lk, [{ mode: 'parallel', authorized_by: mgr.staff }])
    await refuse(await act(pa, 'parallel', mgr, 1, { successor: pb }), 409, 'ALREADY_LINKED')
    await refuse(await act(pb, 'parallel', mgr, 1, { successor: pa }), 409, 'ALREADY_LINKED')
    const d1 = await mk(),
      d2 = await mk(),
      d3 = await mk()
    await link(d1, d2)
    await link(d2, d3)
    await refuse(await act(d1, 'parallel', mgr, 1, { successor: d3 }), 422, 'DEPENDENT_TASKS')
    await refuse(await act(d3, 'parallel', mgr, 1, { successor: d1 }), 422, 'DEPENDENT_TASKS')
    // Parallel does not remove a task's own prerequisites, and it does not add any.
    await refuse(await act(d2, 'claim', alice, undefined, {}), 422, 'BLOCKED_BY_PREREQUISITE')
    assert.equal(
      (await act(pb, 'claim', bob, undefined, {})).status,
      200,
      'a parallel link blocks nothing',
    )
    // Crossed requests at once do not deadlock.
    const x1 = await mk(),
      x2 = await mk()
    const crossed = await Promise.all([
      act(x1, 'parallel', mgr, 1, { successor: x2 }),
      act(x2, 'parallel', sa, 1, { successor: x1 }),
    ])
    assert.deepEqual(crossed.map((r) => r.status).sort(), [200, 409])

    // Filters and the audit trail.
    assert.ok((await listing(sa, '&state=cancelled')).includes(c0))
    const aud = (await q.query(`select action from audit_event where target=any($1)`, [tasks])).rows.map(
      (r) => r.action,
    )
    for (const a of [
      'task_claim',
      'task_submit',
      'task_route',
      'task_cancel',
      'task_reassign',
      'task_parallel',
    ])
      assert.ok(aud.includes(a), a)

    // Grants are live.
    await q.query(
      `update grant_rule set active=false where role=$1 AND operation='post_tasks_id_claim'`,
      [roles.emp],
    )
    assert.equal((await act(await mk(), 'claim', alice, undefined, {})).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where target=any($1) OR actor=any($2)', [tasks, made])
    await run('delete from task_link where predecessor=any($1) OR successor=any($1)', [tasks])
    await run('delete from task where id=any($1)', [tasks])
    await run('delete from submission where id=any($1)', [stuff.subs])
    await run('delete from template where id=any($1)', [stuff.templates])
    await run('delete from request where id=any($1)', [stuff.requests])
    await run('delete from vehicle where id=any($1)', [stuff.vehicles])
    await run('delete from lookup where id=any($1)', [stuff.lookups])
    await run('delete from leave_request where staff=any($1)', [staffIds])
    await run('delete from staff_role where role=any($1)', [Object.values(roles)])
    await run('delete from grant_rule where role=any($1)', [Object.values(roles)])
    await run('delete from role where id=any($1)', [Object.values(roles)])
    await run('delete from session_record where actor=any($1)', [made])
    await run('update staff set manager=NULL where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=any($1)', [[base, other]])
    await q.end().catch(() => {})
  }
})
