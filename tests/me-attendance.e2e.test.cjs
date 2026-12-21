require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('me/attendance: an employee reads only their own intervals', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'ma' + randomUUID().slice(0, 8),
    base = randomUUID(),
    ownRole = randomUUID(),
    orgRole = randomUUID(),
    made = [],
    staffIds = []
  let app
  const account = async (name, o = {}) => {
    const { kind = 'staff', active = true } = o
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
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',$5)`,
        [staff, p, 'E' + name + tag, base, active],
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
  const interval = async (who, state, ageMinutes) => {
    const shift = randomUUID(),
      id = randomUUID()
    await q.query(
      `insert into shift(id,staff,starts,ends,state) values($1,$2,now()-interval '1 day',now()+interval '1 day','active')`,
      [shift, who.staff],
    )
    await q.query(
      `insert into attendance(id,shift,check_in,check_out,state,updated_at) values($1,$2,now()-interval '3 hours',$3,$4,now()-($5||' minutes')::interval)`,
      [id, shift, state === 'open' ? null : new Date(Date.now() - 3600000), state, String(ageMinutes)],
    )
    return id
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      base,
      tag + 'base',
    ])
    for (const id of [ownRole, orgRole])
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        id,
        `r${randomUUID().slice(0, 6)}-${tag}`,
      ])
    await q.query(
      `insert into grant_rule(id,role,operation,scope,active) values($1,$2,'get_me_attendance','own',true)`,
      [randomUUID(), ownRole],
    )
    await q.query(
      `insert into grant_rule(id,role,operation,scope,active) values($1,$2,'get_me_attendance','organization',true)`,
      [randomUUID(), orgRole],
    )
    await q.query(
      `insert into grant_rule(id,role,operation,scope,active) values($1,$2,'get_attendance_id','own',true)`,
      [randomUUID(), ownRole],
    )
    const me = await account('me'),
      mate = await account('mate'),
      hr = await account('hr'),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    await give(me, ownRole)
    await give(mate, ownRole)
    await give(hr, orgRole)
    const open = await interval(me, 'open', 40),
      sub = await interval(me, 'submitted', 30),
      ret = await interval(me, 'returned', 20),
      app1 = await interval(me, 'approved', 10),
      theirs = await interval(mate, 'open', 5)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/me/attendance'
    const call = (qs, u) => fetch(url + qs, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })

    // Only an own-scope grant opens it. An organization grant does not widen it.
    assert.equal((await call('', null)).status, 401)
    for (const u of [nobody, cust, hr]) assert.equal((await call('', u)).status, 403)
    for (const qs of [
      '?limit=0',
      '?limit=101',
      '?x=1',
      '?updated_after=today',
      '?cursor=zz',
      '?staff=' + me.staff,
    ])
      assert.equal((await call(qs, me)).status, 400, qs)

    // Own intervals only, oldest change first, in every state.
    let r = await call('', me)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('cache-control'), 'no-store')
    const page = await r.json()
    assert.deepEqual(
      page.items.map((i) => i.id),
      [open, sub, ret, app1],
    )
    assert.ok(!page.items.some((i) => i.id === theirs))
    assert.deepEqual(
      page.items.map((i) => i.state),
      ['open', 'submitted', 'returned', 'approved'],
    )
    assert.deepEqual(
      Object.keys(page.items[0]).sort(),
      ['check_in', 'id', 'shift', 'state'],
      'open: no check_out, no version',
    )
    assert.deepEqual(Object.keys(page.items[1]).sort(), [
      'check_in',
      'check_out',
      'id',
      'shift',
      'state',
    ])
    assert.equal(page.next_cursor, undefined)
    assert.deepEqual(
      (await (await call('', mate)).json()).items.map((i) => i.id),
      [theirs],
    )

    // Paging and updated_after.
    const seen = []
    let cursor
    do {
      const p = await (await call('?limit=3' + (cursor ? '&cursor=' + cursor : ''), me)).json()
      seen.push(...p.items.map((i) => i.id))
      cursor = p.next_cursor
    } while (cursor)
    assert.deepEqual(seen, [open, sub, ret, app1])
    const after = await q.query(
      `select to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') t from attendance where id=$1`,
      [sub],
    )
    const recent = await (await call('?updated_after=' + after.rows[0].t, me)).json()
    assert.deepEqual(
      recent.items.map((i) => i.id),
      [ret, app1],
    )
    const c1 = (await (await call('?limit=1', me)).json()).next_cursor
    assert.equal(
      (await call('?limit=1&updated_after=2020-01-01T00:00:00Z&cursor=' + c1, me)).status,
      400,
    )
    assert.equal(
      (
        await fetch((await app.getUrl()) + '/api/v1/attendance?limit=1&cursor=' + c1, {
          headers: { authorization: 'Bearer ' + me.token },
        })
      ).status,
      400,
      'a cursor from this listing is not valid for another',
    )
    // The item id is what the employee needs to read the version and close the interval.
    const rec = await fetch((await app.getUrl()) + '/api/v1/attendance/' + open, {
      headers: { authorization: 'Bearer ' + me.token },
    })
    assert.equal(rec.status, 200)
    assert.equal(rec.headers.get('etag'), '"1"')

    // Live: an inactive record ends the session and an ended grant stops the read, both at once.
    await q.query(`update staff set active=false where id=$1`, [me.staff])
    assert.equal((await call('', me)).status, 401)
    await q.query(`update staff set active=true where id=$1`, [me.staff])
    await q.query(`update grant_rule set active=false where role=$1 AND operation='get_me_attendance'`, [
      ownRole,
    ])
    assert.equal((await call('', me)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from attendance where shift in (select id from shift where staff=any($1))', [
      staffIds,
    ])
    await run('delete from shift where staff=any($1)', [staffIds])
    await run('delete from staff_role where role=any($1)', [[ownRole, orgRole]])
    await run('delete from grant_rule where role=any($1)', [[ownRole, orgRole]])
    await run('delete from role where id=any($1)', [[ownRole, orgRole]])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [base])
    await q.end().catch(() => {})
  }
})
