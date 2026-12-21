require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('attendance: scoped reads, check-out, review, correction', { timeout: 90000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'at' + randomUUID().slice(0, 8),
    base = randomUUID(),
    other = randomUUID(),
    roles = { org: randomUUID(), dept: randomUUID(), own: randomUUID(), rep: randomUUID() },
    made = [],
    keys = [],
    staffIds = []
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
        `insert into staff(id,actor,employee_no,full_name,phone,department,manager,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,$5,'t','employee','2020-01-01',true)`,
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
  // An interval for a worker, checked in an hour ago unless said otherwise.
  const interval = async (who, state = 'open', o = {}) => {
    const shift = randomUUID(),
      id = randomUUID()
    await q.query(
      `insert into shift(id,staff,starts,ends,state) values($1,$2,now()-interval '2 hours',now()+interval '6 hours','active')`,
      [shift, who.staff],
    )
    await q.query(
      `insert into attendance(id,shift,check_in,check_out,state) values($1,$2,now()-interval '1 hour',$3,$4)`,
      [id, shift, state === 'open' ? null : (o.out ?? new Date(Date.now() - 600000)), state],
    )
    return { id, shift }
  }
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
    for (const op of ['get_attendance', 'get_attendance_id']) {
      await grant(roles.org, op, 'organization')
      await grant(roles.dept, op, 'department')
      await grant(roles.own, op, 'own')
      await grant(roles.rep, op, 'related')
    }
    for (const op of ['post_attendance_id_check_out', 'post_attendance_id_correct'])
      await grant(roles.own, op, 'own')
    await grant(roles.rep, 'post_attendance_id_review', 'related')
    await grant(roles.own, 'post_attendance_id_review', 'own') // a worker with a review grant still cannot review

    const boss = await account('boss'),
      worker = await account('worker', { manager: boss.staff }),
      peer = await account('peer', { manager: boss.staff }),
      loner = await account('loner'),
      rival = await account('rival', { dept: other }),
      hr = await account('hr'),
      narrow = await account('narrow'),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    await give(boss, roles.rep)
    await give(worker, roles.own)
    await give(peer, roles.own)
    await give(loner, roles.rep) // reviewer grant, but manages nobody
    await give(rival, roles.org)
    await give(hr, roles.org)
    await give(narrow, roles.dept)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/attendance'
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
    const out = (id, u, v = 1, k = randomUUID()) => call(`/${id}/check-out`, 'POST', u, {}, k, v)
    const review = (id, u, v = 1, b = { decision: 'approve' }, k = randomUUID()) =>
      call(`/${id}/review`, 'POST', u, b, k, v)
    const correct = (id, u, v, b, k = randomUUID()) => call(`/${id}/correct`, 'POST', u, b, k, v)
    const iso = (ms) => new Date(Date.now() + ms).toISOString()
    const fix = () => ({ check_in: iso(-7200000), check_out: iso(-3600000), reason: 'forgot to scan' })

    const mine = await interval(worker, 'open')
    const sub = await interval(worker, 'submitted')
    const ret = await interval(worker, 'returned')
    const theirs = await interval(peer, 'submitted')
    const far = await interval(rival, 'submitted')
    const none = await interval(loner, 'submitted')

    // Nothing without a session or a grant.
    const probes = (id) => [
      ['', 'GET'],
      ['/' + id, 'GET'],
      [`/${id}/check-out`, 'POST', {}],
      [`/${id}/correct`, 'POST', fix()],
      [`/${id}/review`, 'POST', { decision: 'approve' }],
    ]
    for (const [path, method, body] of probes(mine.id))
      assert.equal(
        (await call(path, method, null, body, method === 'POST' ? randomUUID() : undefined, 1)).status,
        401,
      )
    for (const u of [nobody, cust])
      for (const [path, method, body] of probes(mine.id))
        assert.equal(
          (await call(path, method, u, body, method === 'POST' ? randomUUID() : undefined, 1)).status,
          403,
        )
    // Each write needs its own grant: the manager cannot close or correct, HR cannot review.
    assert.equal((await out(mine.id, boss)).status, 403)
    assert.equal((await correct(ret.id, boss, 1, fix())).status, 403)
    assert.equal((await review(sub.id, hr)).status, 403)
    assert.equal((await review(sub.id, narrow)).status, 403)

    // Input is strict.
    assert.equal(
      (await call(`/${mine.id}/check-out`, 'POST', worker, {}, randomUUID())).status,
      400,
      'If-Match',
    )
    assert.equal(
      (await call(`/${mine.id}/check-out`, 'POST', worker, {}, undefined, 1)).status,
      400,
      'key',
    )
    assert.equal(
      (await call(`/${mine.id}/check-out`, 'POST', worker, { x: 1 }, randomUUID(), 1)).status,
      400,
    )
    assert.equal((await call('/nope/check-out', 'POST', worker, {}, randomUUID(), 1)).status, 400)
    for (const b of [
      {},
      { ...fix(), extra: 1 },
      { ...fix(), reason: ' ' },
      { ...fix(), check_in: 'yesterday' },
      { ...fix(), check_in: iso(-60000), check_out: iso(-120000) },
    ])
      assert.equal((await correct(ret.id, worker, 1, b)).status, 400)
    for (const b of [
      {},
      { decision: 'maybe' },
      { decision: 'approve', x: 1 },
      { decision: 'return', reason: '' },
    ])
      assert.equal((await review(sub.id, boss, 1, b)).status, 400)
    for (const qs of ['?limit=0', '?x=1', '?state=gone', '?shift=zz', '?reviewer=1', '?cursor=zz'])
      assert.equal((await call(qs, 'GET', hr)).status, 400, qs)

    // Reads follow the grant scope. Out of reach is 404.
    let r = await call('/' + sub.id, 'GET', hr)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'check_in',
      'check_out',
      'created_at',
      'id',
      'shift',
      'state',
      'updated_at',
      'version',
    ])
    assert.deepEqual([rec.state, rec.shift], ['submitted', sub.shift])
    const open = await (await call('/' + mine.id, 'GET', hr)).json()
    assert.ok(!('check_out' in open) && !('reviewer' in open), 'empty fields are omitted')
    for (const [id, who, status] of [
      [sub.id, boss, 200], // direct report
      [theirs.id, boss, 200],
      [none.id, boss, 404], // not a report
      [sub.id, worker, 200], // own
      [theirs.id, worker, 404],
      [sub.id, narrow, 200], // same department
      [far.id, narrow, 404],
      [far.id, hr, 200],
      [sub.id, rival, 200],
    ])
      assert.equal((await call('/' + id, 'GET', who)).status, status, id + ' ' + who.p)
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
    const everyone = [mine, sub, ret, theirs, far, none].map((x) => x.id)
    const asHr = await ids(hr)
    for (const id of everyone) assert.ok(asHr.includes(id))
    const asBoss = await ids(boss)
    for (const id of [mine, sub, ret, theirs].map((x) => x.id)) assert.ok(asBoss.includes(id))
    assert.ok(!asBoss.includes(none.id) && !asBoss.includes(far.id))
    const asNarrow = await ids(narrow)
    assert.ok(asNarrow.includes(none.id) && asNarrow.includes(sub.id) && !asNarrow.includes(far.id))
    assert.deepEqual((await ids(worker)).sort(), [mine, sub, ret].map((x) => x.id).sort())
    assert.deepEqual(await ids(hr, '&shift=' + far.shift), [far.id])
    assert.ok((await ids(hr, '&state=returned')).includes(ret.id))
    assert.ok(!(await ids(hr, '&state=returned')).includes(sub.id))
    assert.deepEqual(await ids(worker, '&state=open'), [mine.id])
    const c1 = (await (await call('?limit=1', 'GET', hr)).json()).next_cursor
    assert.equal(
      (await call('?limit=1&state=open&cursor=' + c1, 'GET', hr)).status,
      400,
      'cursor is bound to filters',
    )

    // Check-out: only the worker, only an open interval, only the current version.
    assert.equal((await out(mine.id, peer)).status, 404, 'someone else cannot close it')
    assert.equal((await out(randomUUID(), worker)).status, 404)
    assert.equal((await out(mine.id, worker, 9)).status, 412)
    const ko = randomUUID()
    r = await out(mine.id, worker, 1, ko)
    assert.equal(r.status, 200)
    const orc = await r.json()
    assert.deepEqual([orc.id, orc.version, orc.state], [mine.id, 2, 'submitted'])
    assert.equal(r.headers.get('etag'), '"2"')
    assert.deepEqual(await (await out(mine.id, worker, 1, ko)).json(), orc, 'replay')
    assert.equal(
      (await call(`/${mine.id}/check-out`, 'POST', worker, {}, ko, 5)).status,
      409,
      'same key, other content',
    )
    assert.equal((await out(mine.id, worker, 2)).status, 409, 'already closed')
    const closed = (
      await q.query('select state,check_out>=check_in ok,reviewer from attendance where id=$1', [
        mine.id,
      ])
    ).rows[0]
    assert.deepEqual(closed, { state: 'submitted', ok: true, reviewer: null })
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='attendance_check_out' AND target=$2`,
          [worker.p, mine.id],
        )
      ).rowCount,
      1,
    )

    // Review: only the direct manager, only submitted work.
    assert.equal((await review(sub.id, peer)).status, 404, 'a peer with a grant is not the manager')
    assert.equal((await review(sub.id, loner)).status, 404, 'a reviewer who manages nobody')
    assert.equal((await review(sub.id, worker)).status, 422, 'no self review')
    assert.equal((await review(randomUUID(), boss)).status, 404)
    assert.equal((await review(sub.id, boss, 9)).status, 412)
    assert.equal((await review(ret.id, boss)).status, 409, 'only submitted work')
    const kr = randomUUID()
    r = await review(sub.id, boss, 1, { decision: 'return', reason: 'times look wrong' }, kr)
    assert.equal(r.status, 200)
    const rrc = await r.json()
    assert.deepEqual([rrc.version, rrc.state], [2, 'returned'])
    assert.deepEqual(
      await (
        await review(sub.id, boss, 1, { decision: 'return', reason: 'times look wrong' }, kr)
      ).json(),
      rrc,
    )
    assert.equal((await review(sub.id, boss, 1, { decision: 'approve' }, kr)).status, 409)
    assert.equal((await review(sub.id, boss, 2)).status, 409, 'already decided')
    assert.equal(
      (await q.query('select reviewer from attendance where id=$1', [sub.id])).rows[0].reviewer,
      boss.staff,
    )
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='attendance_review' AND target=$2 AND reason='times look wrong'`,
          [boss.p, sub.id],
        )
      ).rowCount,
      1,
    )
    const ok = await (await review(theirs.id, boss)).json()
    assert.equal(ok.state, 'approved')

    // Correction: only the worker, only returned work, no future times. Resubmits for review.
    assert.equal((await correct(sub.id, peer, 2, fix())).status, 404)
    assert.equal(
      (await correct(mine.id, worker, 2, fix())).status,
      409,
      'submitted work cannot be corrected',
    )
    assert.equal((await correct(theirs.id, peer, 2, fix())).status, 409, 'approved work is final')
    assert.equal((await correct(sub.id, worker, 9, fix())).status, 412)
    assert.equal(
      (await correct(sub.id, worker, 2, { ...fix(), check_out: iso(3600000) })).status,
      422,
      'future',
    )
    const kc = randomUUID(),
      body = fix()
    r = await correct(sub.id, worker, 2, body, kc)
    assert.equal(r.status, 200)
    const crc = await r.json()
    assert.deepEqual([crc.version, crc.state], [3, 'submitted'])
    assert.deepEqual(await (await correct(sub.id, worker, 2, body, kc)).json(), crc)
    const fixed = (
      await q.query(`select state,reviewer,check_in,check_out from attendance where id=$1`, [sub.id])
    ).rows[0]
    assert.equal(fixed.state, 'submitted')
    assert.equal(fixed.reviewer, null, 'review starts over')
    assert.equal(fixed.check_in.toISOString(), body.check_in)
    assert.equal(fixed.check_out.toISOString(), body.check_out)
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='attendance_correct' AND target=$2 AND reason='forgot to scan'`,
          [worker.p, sub.id],
        )
      ).rowCount,
      1,
    )
    const final = await (await review(sub.id, boss, 3)).json()
    assert.deepEqual([final.version, final.state], [4, 'approved'])

    // Grants are live.
    await q.query(`update grant_rule set active=false where role=$1 AND operation='get_attendance'`, [
      roles.org,
    ])
    assert.equal((await call('', 'GET', hr)).status, 403)
    assert.equal((await call('/' + sub.id, 'GET', hr)).status, 200)
    await q.query('update staff set manager=NULL where id=$1', [worker.staff])
    assert.equal((await review(ret.id, boss)).status, 404, 'management changes take effect at once')
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from attendance where shift in (select id from shift where staff=any($1))', [
      staffIds,
    ])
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
