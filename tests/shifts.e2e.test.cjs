require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('shifts: scheduling, cancelling and checking in', { timeout: 90000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'sh' + randomUUID().slice(0, 8),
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
    keys = [],
    staffIds = []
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
    if (kind !== 'customer') {
      staffIds.push(staff)
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,manager,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,$5,'t','employee','2020-01-01',$6)`,
        [staff, p, 'E' + name + tag, dept, manager, active],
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
    for (const op of ['get_shifts', 'get_shifts_id']) {
      await grant(roles.org, op, 'organization')
      await grant(roles.dept, op, 'department')
      await grant(roles.own, op, 'own')
      await grant(roles.rep, op, 'related')
    }
    for (const op of ['post_shifts', 'post_shifts_id_cancel']) {
      await grant(roles.org, op, 'organization')
      await grant(roles.dept, op, 'department')
      await grant(roles.rep, op, 'related')
      await grant(roles.own, op, 'own') // an own-scope grant still cannot schedule
    }
    await grant(roles.own, 'post_shifts_id_check_in', 'own')
    await grant(roles.own, 'post_attendance_id_check_out', 'own')

    const boss = await account('boss'),
      worker = await account('worker', { manager: boss.staff }),
      mate = await account('mate', { manager: boss.staff }),
      peer = await account('peer'),
      away = await account('away', { dept: other }),
      gone = await account('gone', { manager: boss.staff, active: false }),
      hr = await account('hr'),
      narrow = await account('narrow'),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    await give(boss, roles.rep)
    await give(worker, roles.own)
    await give(mate, roles.own)
    await give(hr, roles.org)
    await give(narrow, roles.dept)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/shifts'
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
    const H = 3600000,
      at = (h) => new Date(Date.now() + h * H).toISOString()
    const mk = (extra = {}) => ({ staff: worker.staff, starts: at(24), ends: at(32), ...extra })
    const post = (b, u = boss, k = randomUUID()) => call('', 'POST', u, b, k)
    const cancel = (id, u, v = 1, b = { reason: 'not needed' }, k = randomUUID()) =>
      call(`/${id}/cancel`, 'POST', u, b, k, v)
    const checkIn = (id, u, v = 1, k = randomUUID()) => call(`/${id}/check-in`, 'POST', u, {}, k, v)
    const direct = async (who, fromH, toH, state = 'planned') => {
      const id = randomUUID()
      await q.query(`insert into shift(id,staff,starts,ends,state) values($1,$2,$3,$4,$5)`, [
        id,
        who.staff,
        at(fromH),
        at(toH),
        state,
      ])
      return id
    }

    // Sessions and grants.
    for (const [path, method, body] of [
      ['', 'GET'],
      ['/' + base, 'GET'],
      ['', 'POST', mk()],
      [`/${base}/cancel`, 'POST', { reason: 'x' }],
      [`/${base}/check-in`, 'POST', {}],
    ])
      assert.equal(
        (await call(path, method, null, body, method === 'POST' ? randomUUID() : undefined, 1)).status,
        401,
      )
    for (const u of [nobody, cust])
      for (const [path, method, body] of [
        ['', 'GET'],
        ['/' + base, 'GET'],
        ['', 'POST', mk()],
        [`/${base}/cancel`, 'POST', { reason: 'x' }],
        [`/${base}/check-in`, 'POST', {}],
      ])
        assert.equal(
          (await call(path, method, u, body, method === 'POST' ? randomUUID() : undefined, 1)).status,
          403,
        )
    assert.equal((await post(mk(), worker)).status, 403, 'own scope cannot schedule')
    assert.equal((await checkIn(base, boss)).status, 403, 'a manager grant is not a check-in grant')
    assert.equal((await checkIn(base, hr)).status, 403)

    // Input is strict. The equal pair must be the same instant, so it is read from the clock once.
    const same = at(5)
    for (const bad of [
      {},
      mk({ extra: 1 }),
      mk({ staff: 'x' }),
      mk({ starts: 'soon' }),
      mk({ starts: same, ends: same }),
      mk({ starts: at(6), ends: at(5) }),
      mk({ starts: at(1), ends: at(26) }),
    ])
      assert.equal((await post(bad)).status, 400)
    assert.equal((await call('', 'POST', boss, mk())).status, 400, 'key required')
    assert.equal((await call('/nope', 'GET', hr)).status, 400)
    assert.equal(
      (await call(`/${base}/cancel`, 'POST', boss, { reason: 'x' }, randomUUID())).status,
      400,
      'If-Match',
    )
    assert.equal(
      (await call(`/${base}/check-in`, 'POST', worker, {}, randomUUID())).status,
      400,
      'If-Match',
    )
    for (const qs of ['?limit=0', '?x=1', '?state=gone', '?staff=zz', '?cursor=zz'])
      assert.equal((await call(qs, 'GET', hr)).status, 400, qs)

    // Refusals leave nothing behind and keep the key usable.
    await q.query(
      `insert into leave_request(id,staff,starts,ends,category,state) values($1,$2,$3,$4,'annual','approved')`,
      [randomUUID(), mate.staff, at(100), at(130)],
    )
    const kr = randomUUID()
    for (const [bad, who, status] of [
      [mk({ starts: at(-8), ends: at(-1) }), boss, 422],
      [mk({ staff: randomUUID() }), boss, 422],
      [mk({ staff: peer.staff }), boss, 422], // not a report
      [mk({ staff: away.staff }), narrow, 422], // other department
      [mk({ staff: gone.staff }), boss, 422], // inactive
      [mk({ staff: mate.staff, starts: at(110), ends: at(118) }), boss, 422], // approved leave
    ])
      assert.equal((await post(bad, who, kr)).status, status, JSON.stringify(bad))
    assert.equal((await q.query('select 1 from dedup where key=$1', [kr])).rowCount, 0)
    assert.equal(
      (
        await q.query(`select 1 from shift where staff=any($1) AND starts>now()`, [
          [worker.staff, peer.staff, away.staff, gone.staff, mate.staff],
        ])
      ).rowCount,
      0,
    )

    // Create, replay, overlap. Each scope schedules within its reach.
    const body = mk()
    let r = await post(body, boss, kr)
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([rc.version, rc.state], [1, 'planned'])
    assert.equal(r.headers.get('etag'), '"1"')
    assert.deepEqual(await (await post(body, boss, kr)).json(), rc, 'replay')
    assert.equal((await post(mk({ ends: at(33) }), boss, kr)).status, 409, 'same key, other content')
    assert.equal((await post(mk({ starts: at(30), ends: at(36) }))).status, 409, 'overlap')
    assert.equal(
      (await post(mk({ starts: at(20), ends: at(25) }), hr)).status,
      409,
      'overlap, any scheduler',
    )
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='shift_create' AND target=$2`,
          [boss.p, rc.id],
        )
      ).rowCount,
      1,
    )
    const next = await (await post(mk({ starts: body.ends, ends: at(40) }))).json()
    const viaHr = await (await post({ staff: away.staff, starts: at(24), ends: at(30) }, hr)).json()
    const viaDept = await (
      await post({ staff: peer.staff, starts: at(24), ends: at(30) }, narrow)
    ).json()

    // Reads follow scope.
    r = await call('/' + rc.id, 'GET', hr)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'created_at',
      'ends',
      'id',
      'staff',
      'starts',
      'state',
      'updated_at',
      'version',
    ])
    for (const [who, status] of [
      [boss, 200],
      [worker, 200],
      [narrow, 200],
      [mate, 404],
      [away, 403],
    ])
      assert.equal((await call('/' + rc.id, 'GET', who)).status, status)
    assert.equal((await call('/' + viaHr.id, 'GET', boss)).status, 404)
    assert.equal((await call('/' + randomUUID(), 'GET', hr)).status, 404)
    const ids = async (u, qs = '') => {
      const seen = []
      let cursor
      do {
        const page = await (
          await call('?limit=2' + qs + (cursor ? '&cursor=' + cursor : ''), 'GET', u)
        ).json()
        seen.push(...page.items.map((i) => i.id))
        cursor = page.next_cursor
      } while (cursor)
      assert.equal(new Set(seen).size, seen.length)
      return seen
    }
    const mine = [rc.id, next.id, viaHr.id, viaDept.id]
    const asHr = await ids(hr)
    for (const id of mine) assert.ok(asHr.includes(id))
    const asBoss = await ids(boss)
    assert.ok(
      asBoss.includes(rc.id) &&
        asBoss.includes(next.id) &&
        !asBoss.includes(viaHr.id) &&
        !asBoss.includes(viaDept.id),
    )
    assert.deepEqual((await ids(worker)).sort(), [rc.id, next.id].sort())
    assert.deepEqual(await ids(hr, '&staff=' + away.staff), [viaHr.id])
    assert.deepEqual(await ids(worker, '&staff=' + away.staff), [], 'filters never widen scope')
    assert.ok(!(await ids(hr, '&state=cancelled')).includes(rc.id))
    const c1 = (await (await call('?limit=1', 'GET', hr)).json()).next_cursor
    assert.equal((await call('?limit=1&state=planned&cursor=' + c1, 'GET', hr)).status, 400)

    // Cancel: only within reach, only planned, with a reason. Claimed work due inside goes back to the queue.
    const task = async (owner, dueH) => {
      const id = randomUUID()
      await q.query(
        `insert into task(id,department,role,kind,target_type,target,owner,claimed,due,state) values($1,$2,$3,'k','t',$4,$5,now(),$6,'claimed')`,
        [id, base, roles.work, randomUUID(), owner, at(dueH)],
      )
      return id
    }
    const inside = await task(worker.staff, 28),
      outside = await task(worker.staff, 60),
      elsewhere = await task(mate.staff, 28)
    assert.equal((await cancel(rc.id, peer)).status, 403, 'no grant')
    assert.equal((await cancel(rc.id, narrow, 1)).status, 200, 'department scope may cancel its own')
    // The above cancelled it; schedule a fresh one to test the rest.
    const fresh = await (await post(mk({ starts: at(48), ends: at(56) }))).json()
    assert.equal((await cancel(viaHr.id, boss)).status, 404, 'outside reach')
    assert.equal((await cancel(randomUUID(), boss)).status, 404)
    assert.equal((await cancel(fresh.id, boss, 9)).status, 412)
    assert.equal((await cancel(fresh.id, boss, 1, {})).status, 400)
    const kc = randomUUID()
    r = await cancel(fresh.id, boss, 1, { reason: 'roster change' }, kc)
    assert.equal(r.status, 200)
    const crc = await r.json()
    assert.deepEqual([crc.version, crc.state], [2, 'cancelled'])
    assert.deepEqual(
      await (await cancel(fresh.id, boss, 1, { reason: 'roster change' }, kc)).json(),
      crc,
    )
    assert.equal((await cancel(fresh.id, boss, 2)).status, 409, 'already cancelled')
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='shift_cancel' AND target=$2 AND reason='roster change'`,
          [boss.p, fresh.id],
        )
      ).rowCount,
      1,
    )
    // The task due at +28h sat inside the first shift (+24h to +32h), which narrow cancelled.
    const t = Object.fromEntries(
      (
        await q.query('select id,state,owner from task where id=any($1)', [[inside, outside, elsewhere]])
      ).rows.map((x) => [x.id, x]),
    )
    assert.deepEqual(
      [t[inside].state, t[inside].owner],
      ['queued', null],
      'due inside the shift: requeued',
    )
    assert.equal(t[outside].state, 'claimed')
    assert.equal(t[elsewhere].state, 'claimed', 'other people keep their work')
    // A cancelled shift no longer blocks its slot.
    assert.equal((await post(mk({ starts: body.starts, ends: body.ends }))).status, 200)

    // Check-in: only the person, only a planned shift, only around its time. It creates the attendance.
    const early = await direct(worker, 0.3, 8), // opens 30 min before the start
      later = await direct(mate, 5, 13),
      done = await direct(worker, -20, -12, 'completed'),
      pending = await direct(mate, -1, 7)
    assert.equal((await checkIn(early, mate)).status, 404, 'not your shift')
    assert.equal((await checkIn(randomUUID(), worker)).status, 404)
    assert.equal((await checkIn(early, worker, 9)).status, 412)
    assert.equal((await checkIn(later, mate)).status, 422, 'too early')
    assert.equal((await checkIn(done, worker)).status, 409, 'not planned')
    await q.query(
      `insert into leave_request(id,staff,starts,ends,category,state) values($1,$2,now()-interval '1 hour',now()+interval '1 hour','sick','approved')`,
      [randomUUID(), mate.staff],
    )
    assert.equal((await checkIn(pending, mate)).status, 422, 'on approved leave')
    assert.equal(
      (await q.query('select 1 from attendance where shift=any($1)', [[later, done, pending]])).rowCount,
      0,
    )
    const ki = randomUUID()
    r = await checkIn(early, worker, 1, ki)
    assert.equal(r.status, 200)
    const irc = await r.json()
    assert.deepEqual([irc.version, irc.state], [1, 'open'])
    assert.deepEqual(await (await checkIn(early, worker, 1, ki)).json(), irc, 'replay')
    const att = (
      await q.query(
        `select shift,state,check_out,abs(extract(epoch from now()-check_in))<30 fresh from attendance where id=$1`,
        [irc.id],
      )
    ).rows[0]
    assert.deepEqual(
      [att.shift, att.state, att.check_out, att.fresh],
      [early, 'open', null, true],
      'the receipt id is the attendance',
    )
    assert.equal(
      (await q.query('select count(*)::int n from attendance where shift=$1', [early])).rows[0].n,
      1,
    )
    const sh = (await q.query('select state,version from shift where id=$1', [early])).rows[0]
    assert.deepEqual(sh, { state: 'active', version: 2 })
    assert.equal((await checkIn(early, worker, 2)).status, 409, 'already active')
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='shift_check_in' AND target=$2`,
          [worker.p, early],
        )
      ).rowCount,
      1,
    )
    assert.equal((await cancel(early, boss, 2)).status, 409, 'an active shift cannot be cancelled')

    // Checking out closes the interval and completes the shift.
    const outKey = randomUUID()
    keys.push(outKey)
    const done2 = await fetch((await app.getUrl()) + `/api/v1/attendance/${irc.id}/check-out`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + worker.token,
        'idempotency-key': outKey,
        'if-match': '"1"',
      },
      body: '{}',
    })
    assert.equal(done2.status, 200)
    assert.equal(
      (await q.query('select state from shift where id=$1', [early])).rows[0].state,
      'completed',
    )

    // Grants are live.
    await q.query(`update grant_rule set active=false where role=$1 AND operation='post_shifts'`, [
      roles.rep,
    ])
    assert.equal((await post(mk({ starts: at(200), ends: at(208) }))).status, 403)
    await q.query('update staff set manager=NULL where id=$1', [worker.staff])
    assert.equal((await call('/' + rc.id, 'GET', boss)).status, 404, 'no longer a report')
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from attendance where shift in (select id from shift where staff=any($1))', [
      staffIds,
    ])
    await run('delete from task where department=any($1)', [[base, other]])
    await run('delete from leave_request where staff=any($1)', [staffIds])
    await run('delete from shift where staff=any($1)', [staffIds])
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
