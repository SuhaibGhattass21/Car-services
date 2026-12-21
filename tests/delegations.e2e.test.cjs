require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('delegations: scoped reads and validated creation', { timeout: 90000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'dl' + randomUUID().slice(0, 8),
    base = randomUUID(),
    other = randomUUID(),
    idle = randomUUID(),
    roles = { org: randomUUID(), dept: randomUUID(), own: randomUUID() },
    made = [],
    keys = []
  let app,
    n = 0
  const account = async (name, o = {}) => {
    const { kind = 'staff', dept = base, active = true } = o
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
    for (const [id, code, active] of [
      [base, 'base', true],
      [other, 'other', true],
      [idle, 'idle', false],
    ])
      await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',$3)`, [
        id,
        tag + code,
        active,
      ])
    for (const id of Object.values(roles))
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        id,
        `r${n++}-${tag}`,
      ])
    for (const op of ['get_delegations', 'get_delegations_id', 'post_delegations'])
      for (const [role, scope] of [
        [roles.org, 'organization'],
        [roles.dept, 'department'],
        [roles.own, 'own'],
      ])
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
          [randomUUID(), role, op, scope],
        )
    const admin = await account('admin'),
      narrow = await account('narrow'),
      boss = await account('boss'),
      acting = await account('acting'),
      boss2 = await account('boss2'),
      bystander = await account('by'),
      away = await account('away', { dept: other }),
      gone = await account('gone', { active: false }),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    await give(admin, roles.org)
    await give(narrow, roles.dept)
    for (const u of [boss, acting, bystander]) await give(u, roles.own)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/delegations'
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
    const day = 86400000,
      at = (d) => new Date(Date.now() + d * day).toISOString()
    const mk = (extra = {}) => ({
      department: base,
      manager: boss.staff,
      delegate: acting.staff,
      starts: at(-1),
      ends: at(5),
      reason: '  annual leave ',
      ...extra,
    })
    const post = (b, u = admin, k = randomUUID()) => call('', 'POST', u, b, k)

    // Sessions and grants. Only organization scope may create.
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
    for (const u of [narrow, boss]) assert.equal((await post(mk(), u)).status, 403)
    assert.equal((await q.query('select 1 from delegation where department=$1', [base])).rowCount, 0)

    // Input is strict.
    for (const bad of [
      {},
      mk({ extra: 1 }),
      mk({ manager: 'x' }),
      mk({ delegate: boss.staff }),
      mk({ starts: 'soon' }),
      mk({ ends: at(-1), starts: at(0) }),
      mk({ ends: at(0), starts: at(0) }),
      mk({ reason: '  ' }),
      mk({ reason: 'x'.repeat(501) }),
    ])
      assert.equal((await post(bad)).status, 400)
    assert.equal((await call('', 'POST', admin, mk())).status, 400, 'key required')
    assert.equal((await call('/nope', 'GET', admin)).status, 400)
    for (const qs of ['?limit=0', '?x=1', '?manager=zz', '?delegate=1', '?cursor=zz'])
      assert.equal((await call(qs, 'GET', admin)).status, 400, qs)

    // Refusals leave nothing behind and keep the key usable.
    const kr = randomUUID()
    for (const bad of [
      mk({ starts: at(-5), ends: at(-1) }),
      mk({ department: idle }),
      mk({ department: randomUUID() }),
      mk({ manager: randomUUID() }),
      mk({ manager: gone.staff }),
      mk({ manager: away.staff }),
      mk({ delegate: randomUUID() }),
      mk({ delegate: gone.staff }),
    ])
      assert.equal((await post(bad, admin, kr)).status, 422, JSON.stringify(bad))
    assert.equal((await q.query('select 1 from dedup where key=$1', [kr])).rowCount, 0)
    assert.equal(
      (await q.query('select 1 from delegation where department=any($1)', [[base, idle]])).rowCount,
      0,
    )

    // Create. A period that has begun is active, a later one is scheduled.
    const body = mk()
    let r = await post(body, admin, kr)
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([rc.version, rc.state], [1, 'active'])
    assert.equal(r.headers.get('etag'), '"1"')
    assert.deepEqual(await (await post(body, admin, kr)).json(), rc, 'replay')
    assert.equal((await post(mk({ reason: 'other' }), admin, kr)).status, 409, 'same key, other content')
    assert.equal((await q.query('select 1 from delegation where manager=$1', [boss.staff])).rowCount, 1)
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='delegation_create' AND target=$2 AND reason='annual leave'`,
          [admin.p, rc.id],
        )
      ).rowCount,
      1,
    )
    // Overlap for the same manager is refused, back to back is fine, other managers are independent.
    const ko = randomUUID()
    assert.equal(
      (await post(mk({ delegate: bystander.staff, starts: at(2), ends: at(8) }), admin, ko)).status,
      409,
    )
    const later = await (await post(mk({ starts: body.ends, ends: at(9) }), admin, randomUUID())).json()
    assert.equal(later.state, 'scheduled')
    const second = await (
      await post(mk({ manager: boss2.staff, delegate: bystander.staff }), admin, ko)
    ).json()
    assert.equal(second.state, 'active', 'the refused attempt kept its key')

    // Reads follow scope.
    r = await call('/' + rc.id, 'GET', admin)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'created_at',
      'delegate',
      'department',
      'ends',
      'id',
      'manager',
      'reason',
      'starts',
      'updated_at',
      'version',
    ])
    assert.deepEqual(
      [rec.manager, rec.delegate, rec.department, rec.reason],
      [boss.staff, acting.staff, base, 'annual leave'],
    )
    assert.equal(rec.starts, body.starts.replace(/Z$/, '000Z'), 'instants keep microseconds')
    for (const [who, status] of [
      [narrow, 200],
      [boss, 200],
      [acting, 200],
      [bystander, 404],
      [boss2, 403],
    ])
      assert.equal((await call('/' + rc.id, 'GET', who)).status, status)
    assert.equal((await call('/' + randomUUID(), 'GET', admin)).status, 404)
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
    const mine = [rc.id, later.id, second.id]
    const all = await ids(admin)
    for (const id of mine) assert.ok(all.includes(id))
    assert.deepEqual((await ids(narrow)).filter((i) => mine.includes(i)).sort(), [...mine].sort())
    assert.deepEqual((await ids(boss)).sort(), [rc.id, later.id].sort(), 'own: given by me')
    assert.deepEqual((await ids(acting)).sort(), [rc.id, later.id].sort(), 'own: held by me')
    assert.deepEqual((await ids(bystander)).sort(), [second.id], 'delegate of another')
    assert.deepEqual(await ids(admin, '&manager=' + boss2.staff), [second.id])
    assert.deepEqual(await ids(admin, '&delegate=' + bystander.staff), [second.id])
    assert.deepEqual(await ids(boss, '&manager=' + boss2.staff), [], 'filters never widen scope')
    assert.ok((await ids(admin, '&department=' + base)).includes(rc.id))
    assert.ok(!(await ids(admin, '&department=' + other)).includes(rc.id))
    const c1 = (await (await call('?limit=1', 'GET', admin)).json()).next_cursor
    assert.equal(
      (await call('?limit=1&manager=' + boss.staff + '&cursor=' + c1, 'GET', admin)).status,
      400,
    )

    // Grants are live.
    await q.query(`update grant_rule set active=false where role=$1 AND operation='post_delegations'`, [
      roles.org,
    ])
    assert.equal((await post(mk({ manager: acting.staff, delegate: boss.staff }))).status, 403)
    assert.equal((await call('/' + rc.id, 'GET', admin)).status, 200)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from delegation where department=any($1)', [[base, other, idle]])
    await run('delete from staff_role where role=any($1)', [Object.values(roles)])
    await run('delete from grant_rule where role=any($1)', [Object.values(roles)])
    await run('delete from role where id=any($1)', [Object.values(roles)])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=any($1)', [[base, other, idle]])
    await q.end().catch(() => {})
  }
})
