require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('me/roster: an employee reads only their own shifts', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'mr' + randomUUID().slice(0, 8),
    base = randomUUID(),
    ownRole = randomUUID(),
    orgRole = randomUUID(),
    made = [],
    staffIds = []
  let app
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
    if (kind !== 'customer') {
      staffIds.push(staff)
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, base],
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
  const H = 3600000,
    t0 = Date.parse('2030-06-10T00:00:00Z')
  const iso = (ms) => new Date(t0 + ms).toISOString()
  const shift = async (who, fromH, toH, state = 'planned') => {
    const id = randomUUID()
    await q.query(`insert into shift(id,staff,starts,ends,state) values($1,$2,$3,$4,$5)`, [
      id,
      who.staff,
      iso(fromH * H),
      iso(toH * H),
      state,
    ])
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
    for (const [role, scope] of [
      [ownRole, 'own'],
      [orgRole, 'organization'],
    ])
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,'get_me_roster',$3,true)`,
        [randomUUID(), role, scope],
      )
    const me = await account('me'),
      mate = await account('mate'),
      hr = await account('hr'),
      nobody = await account('nobody'),
      cust = await account('c', 'customer')
    await give(me, ownRole)
    await give(mate, ownRole)
    await give(hr, orgRole)
    // Day 0 to day 3 of the window. Times in hours from t0.
    const before = await shift(me, -10, -2), // ends before the window
      early = await shift(me, -3, 2, 'completed'), // overlaps the start
      mid = await shift(me, 8, 16, 'active'),
      cancelled = await shift(me, 30, 38, 'cancelled'),
      late = await shift(me, 70, 80), // overlaps the end
      after = await shift(me, 90, 98), // starts after the window
      touching = await shift(me, 72, 73), // starts exactly when the window ends
      theirs = await shift(mate, 8, 16)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/me/roster'
    const win = { starts: iso(0), ends: iso(72 * H) }
    const qs = (o = {}) => '?' + new URLSearchParams({ ...win, ...o }).toString()
    const call = (s, u) => fetch(url + s, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })

    assert.equal((await call(qs(), null)).status, 401)
    for (const u of [nobody, cust, hr]) assert.equal((await call(qs(), u)).status, 403)
    for (const s of [
      '',
      '?starts=' + win.starts,
      '?ends=' + win.ends,
      qs({ ends: win.starts }),
      qs({ ends: iso(-H) }),
      qs({ ends: iso(400 * 24 * H) }),
      qs({ starts: 'today' }),
      qs({ x: 1 }),
      qs({ limit: 0 }),
      qs({ cursor: 'zz' }),
    ])
      assert.equal((await call(s, me)).status, 400, s)

    // Shifts overlapping the window, in start order, in every state. A shift that merely touches is out.
    let r = await call(qs(), me)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('cache-control'), 'no-store')
    const out = await r.json()
    assert.deepEqual(
      out.items.map((i) => i.id),
      [early, mid, cancelled, late],
    )
    assert.deepEqual(
      out.items.map((i) => i.state),
      ['completed', 'active', 'cancelled', 'planned'],
    )
    for (const i of out.items) assert.deepEqual(Object.keys(i).sort(), ['ends', 'id', 'starts', 'state'])
    assert.equal(out.items[1].starts, iso(8 * H).replace(/Z$/, '000Z'))
    for (const id of [before, after, touching, theirs]) assert.ok(!out.items.some((i) => i.id === id))
    assert.equal(out.next_cursor, undefined)
    assert.deepEqual(
      (await (await call(qs(), mate)).json()).items.map((i) => i.id),
      [theirs],
    )

    // Paging walks the window once. The cursor is bound to the window.
    const seen = []
    let cursor
    do {
      const p = await (await call(qs({ limit: 3 }) + (cursor ? '&cursor=' + cursor : ''), me)).json()
      seen.push(...p.items.map((i) => i.id))
      cursor = p.next_cursor
    } while (cursor)
    assert.deepEqual(seen, [early, mid, cancelled, late])
    const c1 = (await (await call(qs({ limit: 1 }), me)).json()).next_cursor
    assert.equal((await call(qs({ limit: 1, ends: iso(80 * H) }) + '&cursor=' + c1, me)).status, 400)
    await q.query(`update shift set updated_at=now()-interval '1 day' where id=$1`, [mid])
    const recent = await (
      await call(qs({ updated_after: new Date(Date.now() - 3600000).toISOString() }), me)
    ).json()
    assert.ok(!recent.items.some((i) => i.id === mid) && recent.items.some((i) => i.id === late))

    // Live: an ended grant stops it at once.
    await q.query(`update grant_rule set active=false where role=$1 AND operation='get_me_roster'`, [
      ownRole,
    ])
    assert.equal((await call(qs(), me)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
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
