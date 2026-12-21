require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

const day = 86400000
const at = (offset) => new Date(Date.now() + offset).toISOString()

test('staff roles: one department, no overlap, live effect', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'sr' + randomUUID().slice(0, 8),
    base = randomUUID(),
    other = randomUUID(),
    adminRole = randomUUID(),
    narrowRole = randomUUID(),
    rGlobal = randomUUID(),
    rBase = randomUUID(),
    rOther = randomUUID(),
    rOff = randomUUID(),
    ops = ['get_staff_roles', 'get_staff_roles_id', 'post_staff_roles'],
    made = [],
    keys = []
  let app
  const account = async (name, { kind = 'staff', dept = base, active = true } = {}) => {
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
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',$5)`,
        [staff, p, 'E' + name + tag, dept, active],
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
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'d','D',true)`,
        [id, tag + code],
      )
    for (const [id, code, dept, active] of [
      [adminRole, 'adm', null, true],
      [narrowRole, 'nar', null, true],
      [rGlobal, 'glob', null, true],
      [rBase, 'base', base, true],
      [rOther, 'oth', other, true],
      [rOff, 'off', null, false],
    ])
      await q.query(`insert into role(id,code,department,label,active) values($1,$2,$3,'x',$4)`, [
        id,
        `${code}-${tag}`,
        dept,
        active,
      ])
    for (const o of ops) {
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'organization',true)`,
        [randomUUID(), adminRole, o],
      )
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'department',true)`,
        [randomUUID(), narrowRole, o],
      )
    }
    await q.query(
      `insert into grant_rule(id,role,operation,scope,active) values($1,$2,'get_catalog_lookups','own',true)`,
      [randomUUID(), rGlobal],
    )
    const admin = await account('admin'),
      narrow = await account('narrow'),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' }),
      t1 = await account('t1'),
      t2 = await account('t2', { dept: other }),
      gone = await account('gone', { active: false })
    await give(admin, adminRole)
    await give(narrow, narrowRole)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1/'
    const call = (path, method, u, body, k) => {
      if (k) keys.push(k)
      return fetch(root + 'staff-roles' + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(k ? { 'idempotency-key': k } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const mk = (extra = {}) => ({ staff: t1.staff, role: rGlobal, starts: at(-day), ...extra })
    const post = (body, k = randomUUID(), u = admin) => call('', 'POST', u, body, k)
    const rows = async (staff) =>
      (await q.query('select count(*)::int n from staff_role where staff=$1', [staff])).rows[0].n

    for (const u of [null, narrow, nobody, cust]) {
      const want = u ? 403 : 401
      assert.equal((await call('', 'GET', u)).status, want)
      assert.equal((await call('/' + randomUUID(), 'GET', u)).status, want)
      assert.equal((await post(mk(), randomUUID(), u)).status, want)
    }
    assert.equal(await rows(t1.staff), 0)

    // Strict input.
    for (const b of [
      {},
      mk({ extra: 1 }),
      mk({ staff: 'x' }),
      mk({ role: 5 }),
      mk({ starts: 'tomorrow' }),
      mk({ ends: at(-2 * day) }),
      mk({ ends: mk().starts }),
      mk({ starts: undefined }),
    ])
      assert.equal((await post(b)).status, 400)
    assert.equal((await call('', 'POST', admin, mk())).status, 400, 'key required')

    // Business refusals each leave nothing behind and keep the key.
    const k = randomUUID()
    const refuse = async (body, code) => {
      const r = await post(body, k)
      assert.equal(r.status, code[0], JSON.stringify(body))
      assert.equal((await r.json()).code, code[1])
    }
    await refuse(mk({ staff: randomUUID() }), [422, 'UNKNOWN_STAFF'])
    await refuse(mk({ staff: gone.staff }), [422, 'STAFF_NOT_ELIGIBLE'])
    await refuse(mk({ role: randomUUID() }), [422, 'UNKNOWN_ROLE'])
    await refuse(mk({ role: rOff }), [422, 'INACTIVE_ROLE'])
    await refuse(mk({ role: rOther }), [422, 'DEPARTMENT_MISMATCH'])
    await refuse(mk({ staff: admin.staff }), [422, 'SELF_ASSIGNMENT'])
    assert.equal(await rows(t1.staff), 0)
    assert.equal(await rows(gone.staff), 0)

    // Success: open ended, scheduled and ended assignments. The earlier refusals did not spend the key.
    const firstBody = mk()
    let r = await post(firstBody, k)
    assert.equal(r.status, 200)
    const open = await r.json()
    assert.deepEqual(Object.keys(open).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([open.version, open.state], [1, 'active'])
    assert.equal(r.headers.get('etag'), '"1"')
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='staff_role_create' AND target=$2`,
          [admin.p, open.id],
        )
      ).rowCount,
      1,
    )
    const future = await (await post(mk({ role: rBase, starts: at(day) }))).json()
    const past = await (await post(mk({ role: rBase, starts: at(-3 * day), ends: at(-2 * day) }))).json()
    assert.deepEqual([future.state, past.state], ['scheduled', 'ended'])

    // Replays return the saved receipt. Other content on the key conflicts.
    assert.deepEqual(await (await post(firstBody, k)).json(), open)
    assert.equal((await post(mk({ role: rBase }), k)).status, 409)

    // Overlap is refused, adjacent periods are fine, and simultaneous requests cannot both win.
    const dup = await post(mk({ starts: at(0) }))
    assert.equal(dup.status, 409)
    assert.equal((await dup.json()).code, 'OVERLAPPING_ASSIGNMENT')
    const d1 = at(10 * day),
      d2 = at(20 * day),
      d3 = at(30 * day)
    const mk2 = (extra) => ({ staff: t2.staff, role: rOther, ...extra })
    assert.equal((await post(mk2({ starts: d1, ends: d2 }))).status, 200)
    assert.equal((await post(mk2({ starts: d2, ends: d3 }))).status, 200, 'adjacent')
    assert.equal((await post(mk2({ starts: at(25 * day), ends: at(40 * day) }))).status, 409)
    const race = await Promise.all([
      post(mk2({ starts: at(50 * day) })),
      post(mk2({ starts: at(50 * day) })),
    ])
    assert.deepEqual(race.map((x) => x.status).sort(), [200, 409])

    // Reads and filters.
    r = await call('/' + open.id, 'GET', admin)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'created_at',
      'id',
      'role',
      'staff',
      'starts',
      'updated_at',
      'version',
    ])
    assert.deepEqual([rec.staff, rec.role], [t1.staff, rGlobal])
    const bounded = await (await call('/' + past.id, 'GET', admin)).json()
    assert.ok(bounded.ends)
    assert.equal((await call('/' + randomUUID(), 'GET', admin)).status, 404)
    assert.equal((await call('/zzz', 'GET', admin)).status, 400)
    const byStaff = await (await call('?staff=' + t1.staff, 'GET', admin)).json()
    assert.deepEqual(
      byStaff.items.map((x) => x.id),
      [open.id, future.id, past.id],
    )
    assert.deepEqual(
      (await (await call(`?staff=${t1.staff}&role=${rBase}`, 'GET', admin)).json()).items.map(
        (x) => x.id,
      ),
      [future.id, past.id],
    )
    const p1 = await (await call('?staff=' + t1.staff + '&limit=2', 'GET', admin)).json()
    const p2 = await (
      await call('?staff=' + t1.staff + '&limit=2&cursor=' + p1.next_cursor, 'GET', admin)
    ).json()
    assert.deepEqual(
      [...p1.items, ...p2.items].map((x) => x.id),
      [open.id, future.id, past.id],
    )
    assert.equal(
      (await call('?limit=2&cursor=' + p1.next_cursor, 'GET', admin)).status,
      400,
      'cursor bound to filters',
    )
    for (const qs of ['?staff=x', '?role=x', '?limit=0', '?x=1'])
      assert.equal((await call(qs, 'GET', admin)).status, 400, qs)

    // Only the currently effective assignment grants access.
    const me = await (
      await fetch(root + 'auth/me', { headers: { authorization: 'Bearer ' + t1.token } })
    ).json()
    assert.deepEqual([me.roles.length, me.permissions], [1, ['get_catalog_lookups']])
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const roles = [adminRole, narrowRole, rGlobal, rBase, rOther, rOff]
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=any($1)', [[base, other]])
    await q.end().catch(() => {})
  }
})
