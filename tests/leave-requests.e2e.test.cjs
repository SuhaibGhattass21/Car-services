require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('leave requests: ask, decide, withdraw', { timeout: 90000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'lv' + randomUUID().slice(0, 8),
    base = randomUUID(),
    other = randomUUID(),
    roles = { org: randomUUID(), dept: randomUUID(), own: randomUUID(), rep: randomUUID() },
    made = [],
    keys = []
  let app,
    n = 0
  const account = async (name, o = {}) => {
    const { kind = 'staff', dept = base, manager = null, active = true } = o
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
        `insert into staff(id,actor,employee_no,full_name,phone,department,manager,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,$5,'t','employee','2020-01-01',$6)`,
        [staff, p, 'E' + name + tag, dept, manager, active],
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
    for (const [id, code] of [
      [base, 'base'],
      [other, 'other'],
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
    const grant = (role, op, scope) =>
      q.query(`insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`, [
        randomUUID(),
        role,
        op,
        scope,
      ])
    for (const op of ['get_leave_requests', 'get_leave_requests_id']) {
      await grant(roles.org, op, 'organization')
      await grant(roles.dept, op, 'department')
      await grant(roles.own, op, 'own')
      await grant(roles.rep, op, 'related')
    }
    await grant(roles.org, 'post_leave_requests', 'organization')
    await grant(roles.own, 'post_leave_requests', 'own')
    await grant(roles.own, 'post_leave_requests_id_withdraw', 'own')
    await grant(roles.rep, 'post_leave_requests_id_decide', 'related')
    await grant(roles.own, 'post_leave_requests_id_decide', 'own') // a worker with a decide grant still cannot decide

    const boss = await account('boss'),
      worker = await account('worker', { manager: boss.staff }),
      mate = await account('mate', { manager: boss.staff }),
      peer = await account('peer'),
      hr = await account('hr'),
      narrow = await account('narrow'),
      gone = await account('gone', { active: false }),
      rival = await account('rival', { dept: other }),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    await give(boss, roles.rep)
    await give(worker, roles.own)
    await give(mate, roles.own)
    await give(peer, roles.rep)
    await give(hr, roles.org)
    await give(narrow, roles.dept)
    await give(rival, roles.own)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/leave-requests'
    const call = (path, method, u, body, k, version) => {
      if (k) keys.push(k)
      return fetch(url + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(k ? { 'idempotency-key': k } : {}),
          ...(version === undefined ? {} : { 'if-match': `"${version}"` }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const day = 86400000,
      at = (d) => new Date(Date.now() + d * day).toISOString()
    const mk = (extra = {}) => ({
      staff: worker.staff,
      starts: at(10),
      ends: at(14),
      category: 'annual',
      reason: '  family trip ',
      ...extra,
    })
    const post = (b, u = worker, k = randomUUID()) => call('', 'POST', u, b, k)
    const decide = (id, u, v = 1, b = { decision: 'approve' }, k = randomUUID()) =>
      call(`/${id}/decide`, 'POST', u, b, k, v)
    const withdraw = (id, u, v = 1, b = { reason: 'plans changed' }, k = randomUUID()) =>
      call(`/${id}/withdraw`, 'POST', u, b, k, v)

    // Sessions and grants.
    const probes = (id) => [
      ['', 'GET'],
      ['/' + id, 'GET'],
      ['', 'POST', mk()],
      [`/${id}/decide`, 'POST', { decision: 'approve' }],
      [`/${id}/withdraw`, 'POST', { reason: 'x' }],
    ]
    for (const [path, method, body] of probes(base))
      assert.equal(
        (await call(path, method, null, body, method === 'POST' ? randomUUID() : undefined, 1)).status,
        401,
      )
    for (const u of [nobody, cust])
      for (const [path, method, body] of probes(base))
        assert.equal(
          (await call(path, method, u, body, method === 'POST' ? randomUUID() : undefined, 1)).status,
          403,
        )
    assert.equal((await post(mk(), narrow)).status, 403, 'department scope cannot ask')
    assert.equal((await post(mk(), boss)).status, 403, 'a manager grant is not an asking grant')

    let same
    // Input is strict.
    for (const bad of [
      {},
      mk({ extra: 1 }),
      mk({ staff: 'x' }),
      mk({ starts: 'soon' }),
      mk({ starts: (same = at(5)), ends: same }),
      mk({ starts: at(5), ends: at(4) }),
      mk({ starts: at(1), ends: at(400) }),
      mk({ category: ' ' }),
      mk({ reason: '' }),
    ])
      assert.equal((await post(bad)).status, 400)
    assert.equal((await call('', 'POST', worker, mk())).status, 400, 'key required')
    assert.equal((await call('/nope', 'GET', hr)).status, 400)
    for (const qs of ['?limit=0', '?x=1', '?state=gone', '?staff=zz', '?cursor=zz'])
      assert.equal((await call(qs, 'GET', hr)).status, 400, qs)

    // Refusals leave nothing behind and keep the key usable.
    const kr = randomUUID()
    for (const [bad, who, status] of [
      [mk({ starts: at(-5), ends: at(-1) }), worker, 422],
      [mk({ staff: mate.staff }), worker, 403], // for someone else
      [mk({ staff: randomUUID() }), worker, 403], // indistinguishable from someone else
      [mk({ staff: randomUUID() }), hr, 422],
      [mk({ staff: gone.staff }), hr, 422],
    ])
      assert.equal((await post(bad, who, kr)).status, status, JSON.stringify(bad))
    assert.equal((await q.query('select 1 from dedup where key=$1', [kr])).rowCount, 0)
    assert.equal(
      (await q.query('select 1 from leave_request where staff=any($1)', [[worker.staff, mate.staff]]))
        .rowCount,
      0,
    )

    // Create, replay, overlap.
    const body = mk()
    let r = await post(body, worker, kr)
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([rc.version, rc.state], [1, 'pending'])
    assert.equal(r.headers.get('etag'), '"1"')
    assert.deepEqual(await (await post(body, worker, kr)).json(), rc, 'replay')
    assert.equal(
      (await post(mk({ category: 'sick' }), worker, kr)).status,
      409,
      'same key, other content',
    )
    assert.equal((await post(mk({ starts: at(13), ends: at(20) }))).status, 409, 'overlap')
    assert.equal((await post(mk({ starts: at(8), ends: at(11) }))).status, 409, 'overlap')
    assert.equal((await post(mk({ starts: at(10), ends: at(14) }), mate.staff && mate)).status, 403)
    const adjacent = await (
      await post(mk({ starts: body.ends, ends: at(18), reason: undefined }))
    ).json()
    const behalf = await (await post(mk({ staff: mate.staff, category: 'sick' }), hr)).json()
    assert.equal(
      (
        await q.query(
          `select after_data->>'on_behalf' b from audit_event where actor=$1 AND action='leave_request_create' AND target=$2`,
          [hr.p, behalf.id],
        )
      ).rows[0].b,
      'true',
    )

    // Read back and scope.
    r = await call('/' + rc.id, 'GET', worker)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'category',
      'created_at',
      'ends',
      'id',
      'reason',
      'staff',
      'starts',
      'state',
      'updated_at',
      'version',
    ])
    assert.deepEqual(
      [rec.state, rec.reason, rec.category, rec.staff],
      ['pending', 'family trip', 'annual', worker.staff],
    )
    const lean = await (await call('/' + adjacent.id, 'GET', hr)).json()
    assert.ok(!('reason' in lean) && !('reviewer' in lean), 'empty fields are omitted')
    for (const [who, status] of [
      [boss, 200],
      [narrow, 200],
      [hr, 200],
      [mate, 404],
      [peer, 404],
      [rival, 404],
    ])
      assert.equal((await call('/' + rc.id, 'GET', who)).status, status)
    assert.equal((await call('/' + randomUUID(), 'GET', hr)).status, 404)
    const ids = async (u, qs = '') => {
      const seen = []
      let cursor
      do {
        const page = await (
          await call('?limit=1' + qs + (cursor ? '&cursor=' + cursor : ''), 'GET', u)
        ).json()
        seen.push(...page.items.map((i) => i.id))
        cursor = page.next_cursor
      } while (cursor)
      assert.equal(new Set(seen).size, seen.length)
      return seen
    }
    const three = [rc.id, adjacent.id, behalf.id]
    assert.deepEqual((await ids(hr)).filter((i) => three.includes(i)).sort(), [...three].sort())
    assert.deepEqual((await ids(boss)).sort(), [...three].sort())
    assert.deepEqual((await ids(worker)).sort(), [rc.id, adjacent.id].sort())
    assert.deepEqual(await ids(mate), [behalf.id])
    assert.deepEqual(await ids(rival), [])
    assert.deepEqual(await ids(hr, '&staff=' + mate.staff), [behalf.id])
    assert.deepEqual(await ids(worker, '&staff=' + mate.staff), [], 'filters never widen scope')
    assert.deepEqual((await ids(hr, '&state=pending')).filter((i) => three.includes(i)).length, 3)
    assert.deepEqual(await ids(hr, '&state=approved&staff=' + worker.staff), [])
    const c1 = (await (await call('?limit=1', 'GET', hr)).json()).next_cursor
    assert.equal((await call('?limit=1&state=pending&cursor=' + c1, 'GET', hr)).status, 400)

    // Decide: only the direct manager, only pending, reject needs a reason.
    await q.query(`insert into shift(id,staff,starts,ends,state) values($1,$2,$3,$4,'planned')`, [
      randomUUID(),
      worker.staff,
      at(11),
      at(11.3),
    ])
    assert.equal((await decide(rc.id, peer)).status, 404, 'a peer with a grant is not the manager')
    assert.equal((await decide(rc.id, hr)).status, 403, 'no decide grant')
    assert.equal((await decide(rc.id, worker)).status, 422, 'no self decision')
    assert.equal((await decide(randomUUID(), boss)).status, 404)
    assert.equal(
      (await call(`/${rc.id}/decide`, 'POST', boss, { decision: 'approve' }, randomUUID())).status,
      400,
      'If-Match',
    )
    for (const b of [{}, { decision: 'maybe' }, { decision: 'reject' }, { decision: 'approve', x: 1 }])
      assert.equal((await decide(rc.id, boss, 1, b)).status, 400)
    assert.equal((await decide(rc.id, boss, 9)).status, 412)
    const kd = randomUUID()
    r = await decide(rc.id, boss, 1, { decision: 'approve', reason: 'enjoy' }, kd)
    assert.equal(r.status, 200)
    const drc = await r.json()
    assert.deepEqual([drc.version, drc.state], [2, 'approved'])
    assert.deepEqual(
      await (await decide(rc.id, boss, 1, { decision: 'approve', reason: 'enjoy' }, kd)).json(),
      drc,
    )
    assert.equal((await decide(rc.id, boss, 2)).status, 409, 'already decided')
    assert.equal(
      (await q.query('select reviewer from leave_request where id=$1', [rc.id])).rows[0].reviewer,
      boss.staff,
    )
    const audit = (
      await q.query(
        `select reason,after_data from audit_event where actor=$1 AND action='leave_request_decide' AND target=$2`,
        [boss.p, rc.id],
      )
    ).rows
    assert.equal(audit.length, 1)
    assert.deepEqual(
      [audit[0].reason, audit[0].after_data.state, audit[0].after_data.planned_shifts],
      ['enjoy', 'approved', 1],
    )
    const no = await (
      await decide(behalf.id, boss, 1, { decision: 'reject', reason: 'busy season' })
    ).json()
    assert.equal(no.state, 'rejected')

    // Withdraw: only the person, only pending, needs a reason.
    assert.equal((await withdraw(adjacent.id, mate)).status, 404)
    assert.equal((await withdraw(adjacent.id, boss)).status, 403, 'no withdraw grant')
    assert.equal((await withdraw(rc.id, worker, 2)).status, 409, 'approved cannot be withdrawn')
    assert.equal((await withdraw(behalf.id, mate, 2)).status, 409, 'rejected cannot be withdrawn')
    assert.equal((await withdraw(adjacent.id, worker, 9)).status, 412)
    assert.equal((await withdraw(adjacent.id, worker, 1, {})).status, 400)
    assert.equal(
      (await call(`/${adjacent.id}/withdraw`, 'POST', worker, { reason: 'x' }, randomUUID())).status,
      400,
      'If-Match',
    )
    const kw = randomUUID()
    r = await withdraw(adjacent.id, worker, 1, { reason: 'plans changed' }, kw)
    assert.equal(r.status, 200)
    const wrc = await r.json()
    assert.deepEqual([wrc.version, wrc.state], [2, 'cancelled'])
    assert.deepEqual(
      await (await withdraw(adjacent.id, worker, 1, { reason: 'plans changed' }, kw)).json(),
      wrc,
    )
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='leave_request_withdraw' AND target=$2 AND reason='plans changed'`,
          [worker.p, adjacent.id],
        )
      ).rowCount,
      1,
    )
    // A withdrawn or rejected period can be asked for again; an approved one still blocks.
    assert.equal((await post(mk({ starts: body.ends, ends: at(18) }))).status, 200)
    assert.equal((await post(mk({ staff: mate.staff, category: 'sick' }), mate)).status, 200)
    assert.equal((await post(mk({ starts: at(11), ends: at(12) }))).status, 409)

    // Grants and management are live.
    await q.query('update staff set manager=NULL where id=$1', [mate.staff])
    assert.equal((await call('/' + behalf.id, 'GET', boss)).status, 404, 'no longer a report')
    await q.query(
      `update grant_rule set active=false where role=$1 AND operation='get_leave_requests'`,
      [roles.org],
    )
    assert.equal((await call('', 'GET', hr)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from leave_request where staff in (select id from staff where actor=any($1))', [
      made,
    ])
    await run('delete from shift where staff in (select id from staff where actor=any($1))', [made])
    await run('delete from staff_role where role=any($1)', [Object.values(roles)])
    await run('delete from grant_rule where role=any($1)', [Object.values(roles)])
    await run('delete from role where id=any($1)', [Object.values(roles)])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1) AND manager IS NOT NULL', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=any($1)', [[base, other]])
    await q.end().catch(() => {})
  }
})
