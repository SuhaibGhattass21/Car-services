require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('transitions: read-only history, reached by who made the change', { timeout: 90000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'tr' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    other = randomUUID(),
    made = [],
    roles = [],
    targets = []
  let app
  const role = async (name, scope) => {
    const id = randomUUID()
    roles.push(id)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
      id,
      `${name}-${tag}`,
    ])
    for (const op of ['get_transitions', 'get_transitions_id'])
      await q.query(`insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`, [
        randomUUID(),
        id,
        op,
        scope,
      ])
    return id
  }
  const account = async (name, o = {}) => {
    const { kind = 'staff', dept = base, manager = null, r = null } = o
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
    if (r)
      await q.query(
        `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
        [randomUUID(), staff, r],
      )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, staff }
  }
  try {
    await q.connect()
    for (const [id, c] of [
      [base, 'a'],
      [other, 'b'],
    ])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [id, tag + c],
      )
    const boss = await account('boss', { r: await role('boss', 'related') })
    const sa = await account('sa', { r: await role('sa', 'organization') }),
      mgr = await account('mgr', { r: await role('mgr', 'department') }),
      emp = await account('emp', { r: await role('emp', 'own') }),
      sub = await account('sub', { manager: boss.staff }),
      away = await account('away', { dept: other }),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    const target = randomUUID()
    targets.push(target)
    const t0 = Date.now() - 3600_000
    const add = async (actor, prev, cur, minutes, reason) => {
      const id = randomUUID()
      await q.query(
        `insert into transition(id,target_type,target,previous,current,reason,actor,occurred,correlation) values($1,'task',$2,$3,$4,$5,$6,$7,$8)`,
        [id, target, prev, cur, reason ?? null, actor, new Date(t0 + minutes * 60_000), randomUUID()],
      )
      return id
    }
    const first = await add(emp.p, null, 'queued', 0)
    const second = await add(sub.p, 'queued', 'claimed', 5, 'taking it')
    const third = await add(away.p, 'claimed', 'submitted', 20)
    const sys = await add(null, 'submitted', 'approved', 21)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const get = (path, u) =>
      fetch(root + '/transitions' + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const mine = async (u, qs = '') => {
      const r = await get('?limit=100' + qs, u)
      assert.equal(r.status, 200)
      return (await r.json()).items.filter((x) => x.target === target).map((x) => x.id)
    }

    // Access.
    assert.equal((await get('')).status, 401)
    for (const u of [nobody, cust]) {
      assert.equal((await get('', u)).status, 403)
      assert.equal((await get('/' + first, u)).status, 403)
    }
    // Validation.
    for (const bad of [
      '?actor=x',
      '?limit=0',
      '?limit=101',
      '?cursor=zz',
      '?state=a',
      '?updated_after=yesterday',
    ])
      assert.equal((await get(bad, sa)).status, 400, bad)
    assert.equal((await get('/nope', sa)).status, 400)
    assert.equal((await get('/' + randomUUID(), sa)).status, 404)

    // Reach is by who made the change.
    assert.deepEqual((await mine(sa)).sort(), [first, second, third, sys].sort())
    assert.deepEqual(
      (await mine(mgr)).sort(),
      [first, second].sort(),
      'department: not another department, not the system',
    )
    assert.deepEqual(await mine(emp), [first], 'own')
    assert.deepEqual(await mine(boss), [second], 'direct reports')
    // Reads follow the same reach and never reveal that a hidden row exists.
    assert.equal((await get('/' + third, mgr)).status, 404)
    assert.equal((await get('/' + sys, mgr)).status, 404)
    assert.equal((await get('/' + first, boss)).status, 404)
    assert.equal((await get('/' + sys, sa)).status, 200)
    const r2 = await get('/' + second, mgr)
    assert.equal(r2.status, 200)
    assert.equal(r2.headers.get('cache-control'), 'no-store')
    assert.ok(r2.headers.get('etag'))
    const row = await r2.json()
    assert.deepEqual(
      [row.previous, row.current, row.reason, row.actor, row.target_type, row.elapsed_seconds],
      ['queued', 'claimed', 'taking it', sub.p, 'task', 300],
    )
    // Elapsed time runs from the previous change of the same record.
    const f = await (await get('/' + first, sa)).json()
    assert.equal('elapsed_seconds' in f && 'previous' in f, false, 'a first change has neither')
    assert.equal((await (await get('/' + sys, sa)).json()).elapsed_seconds, 60)
    assert.equal('actor' in (await (await get('/' + sys, sa)).json()), false)
    // Filters narrow and never widen.
    assert.deepEqual(await mine(sa, '&actor=' + sub.p), [second])
    assert.deepEqual(await mine(mgr, '&actor=' + away.p), [])
    assert.deepEqual(await mine(emp, '&actor=' + sub.p), [])
    assert.ok(
      (await mine(sa, '&updated_after=' + new Date(Date.now() + 60000).toISOString())).length === 0,
    )
    // Paging: cursor is bound to its filters.
    const seen = []
    let url = '?limit=1&actor=' + emp.p
    let page = await (await get(url, sa)).json()
    seen.push(...page.items.map((x) => x.id))
    assert.ok(!page.next_cursor || seen.length === 1)
    page = await (await get('?limit=1', sa)).json()
    assert.equal(page.items.length, 1)
    assert.ok(page.next_cursor)
    assert.equal(
      (await get('?limit=1&actor=' + emp.p + '&cursor=' + encodeURIComponent(page.next_cursor), sa))
        .status,
      400,
    )
    assert.equal((await get('?limit=1&cursor=' + encodeURIComponent(page.next_cursor), sa)).status, 200)
    // No write operation exists.
    assert.equal(
      (
        await fetch(root + '/transitions', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + sa.token, 'content-type': 'application/json' },
          body: '{}',
        })
      ).status,
      404,
    )
    // Grants are live.
    await q.query(
      `update grant_rule set active=false where operation='get_transitions' AND role=any($1)`,
      [roles],
    )
    assert.equal((await get('', sa)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from transition where target=any($1)', [targets])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('update staff set manager=null where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=any($1)', [[base, other]])
    await q.end().catch(() => {})
  }
})
