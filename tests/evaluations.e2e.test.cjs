require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('evaluations: managers record measured performance', { timeout: 90000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'ev' + randomUUID().slice(0, 8),
    base = randomUUID(),
    other = randomUUID(),
    roles = {
      org: randomUUID(),
      dept: randomUUID(),
      own: randomUUID(),
      rep: randomUUID(),
      work: randomUUID(),
    },
    made = [],
    keys = []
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
    if (kind !== 'customer')
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,manager,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,$5,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, dept, manager],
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
  const task = (owner, state, finished) =>
    q.query(
      `insert into task(id,department,role,kind,target_type,target,owner,claimed,finished,state) values($1,$2,$3,'k','t',$4,$5,now(),$6,$7)`,
      [randomUUID(), base, roles.work, randomUUID(), owner, finished, state],
    )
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
    for (const op of ['get_evaluations', 'get_evaluations_id', 'post_evaluations'])
      for (const [role, scope] of [
        [roles.org, 'organization'],
        [roles.dept, 'department'],
        [roles.own, 'own'],
        [roles.rep, 'related'],
      ])
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
          [randomUUID(), role, op, scope],
        )
    const boss = await account('boss'),
      worker = await account('worker', { manager: boss.staff }),
      other1 = await account('other1', { manager: boss.staff }),
      peer = await account('peer'),
      rival = await account('rival', { dept: other }),
      hr = await account('hr'),
      narrow = await account('narrow'),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    await give(boss, roles.rep)
    await give(worker, roles.own)
    await give(peer, roles.rep) // may try, manages nobody
    await give(hr, roles.org)
    await give(narrow, roles.dept)
    await give(rival, roles.rep)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/evaluations'
    const call = (path, method, u, body, k) => {
      if (k) keys.push(k)
      return fetch(url + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(k ? { 'idempotency-key': k } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const mk = (extra = {}) => ({
      staff: worker.staff,
      starts: '2025-03-01',
      ends: '2025-03-31',
      comments: '  steady, careful work ',
      ...extra,
    })
    const post = (b, u = boss, k = randomUUID()) => call('', 'POST', u, b, k)

    // Work measured for March 2025 in Cairo time (UTC+2 then): three count, five do not.
    for (const [owner, state, at] of [
      [worker.staff, 'approved', '2025-03-10T09:00:00Z'],
      [worker.staff, 'approved', '2025-03-31T21:30:00Z'], // 23:30 on the last day
      [worker.staff, 'approved', '2025-02-28T22:30:00Z'], // 00:30 on the first day
      [worker.staff, 'approved', '2025-02-28T21:30:00Z'], // 23:30 the day before
      [worker.staff, 'approved', '2025-03-31T22:30:00Z'], // 00:30 the day after
      [worker.staff, 'submitted', '2025-03-12T09:00:00Z'], // not yet approved
      [worker.staff, 'approved', null], // no finish time
      [other1.staff, 'approved', '2025-03-11T09:00:00Z'], // someone else's
    ])
      await task(owner, state, at)

    // Sessions and grants.
    for (const [path, method, body] of [
      ['', 'GET'],
      ['/' + base, 'GET'],
      ['', 'POST', mk()],
    ])
      assert.equal(
        (await call(path, method, null, body, method === 'POST' ? randomUUID() : undefined)).status,
        401,
      )
    for (const u of [nobody, cust])
      for (const [path, method, body] of [
        ['', 'GET'],
        ['/' + base, 'GET'],
        ['', 'POST', mk()],
      ])
        assert.equal(
          (await call(path, method, u, body, method === 'POST' ? randomUUID() : undefined)).status,
          403,
        )

    // Input is strict.
    for (const bad of [
      {},
      mk({ extra: 1 }),
      mk({ staff: 'x' }),
      mk({ starts: '2025-02-30' }),
      mk({ starts: '2025-04-01', ends: '2025-03-01' }),
      mk({ starts: '2024-01-01', ends: '2025-03-01' }),
      mk({ comments: ' ' }),
      mk({ comments: 'x'.repeat(2001) }),
    ])
      assert.equal((await post(bad)).status, 400)
    assert.equal((await call('', 'POST', boss, mk())).status, 400, 'key required')
    assert.equal((await call('/nope', 'GET', hr)).status, 400)
    for (const qs of ['?limit=0', '?x=1', '?staff=zz', '?reviewer=1', '?cursor=zz'])
      assert.equal((await call(qs, 'GET', hr)).status, 400, qs)

    // Refusals leave nothing behind and keep the key usable.
    const kr = randomUUID()
    // The app counts calendar days in Cairo. Using the UTC date breaks for two hours every night.
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' })
    for (const [bad, who] of [
      [mk({ staff: peer.staff }), boss], // not a report
      [mk({ staff: boss.staff }), boss], // yourself
      [mk({ staff: randomUUID() }), boss],
      [mk(), peer], // manages nobody
      [mk(), hr], // an organization grant is not management
      [mk(), worker],
      [mk({ starts: '2026-01-01', ends: today }), boss], // still running
      [mk({ starts: '2026-01-01', ends: '2099-01-01' }), boss],
    ]) {
      const s = (await post(bad, who, kr)).status
      assert.ok(s === 422 || s === 400, `${JSON.stringify(bad)} -> ${s}`)
      assert.notEqual(s, 200)
    }
    assert.equal((await post(mk({ staff: peer.staff }), boss, kr)).status, 422)
    assert.equal((await post(mk({ starts: '2026-01-01', ends: today }), boss, kr)).status, 422)
    assert.equal((await q.query('select 1 from dedup where key=$1', [kr])).rowCount, 0)
    assert.equal(
      (await q.query('select 1 from evaluation where staff=any($1)', [[worker.staff, peer.staff]]))
        .rowCount,
      0,
    )

    // Create. The count is measured, the reviewer is the caller, and neither can be supplied.
    const body = mk()
    let r = await post(body, boss, kr)
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([rc.version, rc.state], [1, 'recorded'])
    assert.equal(r.headers.get('etag'), '"1"')
    assert.deepEqual(await (await post(body, boss, kr)).json(), rc, 'replay')
    assert.equal(
      (await post(mk({ comments: 'other' }), boss, kr)).status,
      409,
      'same key, other content',
    )
    assert.equal((await post(mk({ task_count: 99 }))).status, 400, 'count cannot be supplied')
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='evaluation_create' AND target=$2`,
          [boss.p, rc.id],
        )
      ).rowCount,
      1,
    )
    // Overlapping periods for one person are refused. Back to back is fine.
    assert.equal((await post(mk({ starts: '2025-03-31', ends: '2025-04-15' }))).status, 409)
    assert.equal((await post(mk({ starts: '2025-02-01', ends: '2025-03-01' }))).status, 409)
    const next = await (
      await post(mk({ starts: '2025-04-01', ends: '2025-04-30', comments: 'quiet month' }))
    ).json()
    const mine2 = await (await post(mk({ staff: other1.staff }))).json()

    // Read back.
    r = await call('/' + rc.id, 'GET', hr)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'comments',
      'created_at',
      'ends',
      'id',
      'reviewer',
      'staff',
      'starts',
      'task_count',
      'updated_at',
      'version',
    ])
    assert.deepEqual(
      [rec.staff, rec.reviewer, rec.starts, rec.ends, rec.task_count, rec.comments],
      [worker.staff, boss.staff, '2025-03-01', '2025-03-31', 3, 'steady, careful work'],
    )
    assert.equal(
      (await call('/' + next.id, 'GET', hr).then((x) => x.json())).task_count,
      1,
      'the 00:30 task belongs to April',
    )
    assert.equal((await call('/' + mine2.id, 'GET', hr).then((x) => x.json())).task_count, 1)

    // Reads follow scope. Out of reach is 404.
    for (const [who, status] of [
      [boss, 200],
      [worker, 200], // about me
      [narrow, 200],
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
    const all3 = [rc.id, next.id, mine2.id]
    assert.deepEqual((await ids(hr)).filter((i) => all3.includes(i)).sort(), [...all3].sort())
    assert.deepEqual((await ids(boss)).sort(), [...all3].sort(), 'direct reports')
    assert.deepEqual((await ids(worker)).sort(), [rc.id, next.id].sort(), 'about me only')
    assert.deepEqual(await ids(rival), [])
    assert.deepEqual(await ids(hr, '&staff=' + other1.staff), [mine2.id])
    assert.deepEqual(await ids(hr, '&reviewer=' + peer.staff), [])
    assert.deepEqual(await ids(worker, '&staff=' + other1.staff), [], 'filters never widen scope')
    const c1 = (await (await call('?limit=1', 'GET', hr)).json()).next_cursor
    assert.equal((await call('?limit=1&staff=' + worker.staff + '&cursor=' + c1, 'GET', hr)).status, 400)

    // Grants and management are live.
    await q.query('update staff set manager=NULL where id=$1', [worker.staff])
    assert.equal((await post(mk({ starts: '2025-05-01', ends: '2025-05-31' }))).status, 422)
    assert.equal((await call('/' + rc.id, 'GET', boss)).status, 404, 'no longer a report')
    await q.query(`update grant_rule set active=false where role=$1 AND operation='get_evaluations'`, [
      roles.org,
    ])
    assert.equal((await call('', 'GET', hr)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from evaluation where staff in (select id from staff where actor=any($1))', [made])
    await run('delete from task where department=any($1)', [[base, other]])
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
