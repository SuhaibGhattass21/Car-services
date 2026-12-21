require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('roles and permission replacement', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'rt' + randomUUID().slice(0, 8),
    base = randomUUID(),
    other = randomUUID(),
    adminRole = randomUUID(),
    narrowRole = randomUUID(),
    target = randomUUID(),
    ops = ['get_roles', 'get_roles_id', 'post_roles', 'post_roles_id_permissions'],
    made = [],
    keys = []
  let app
  const account = async (name, kind = 'staff') => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID(),
      sid = randomUUID()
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
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, base],
      )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [sid, p, tokenHash(token)],
    )
    return { p, token, staff, sid }
  }
  const give = (u, role) =>
    q.query(`insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`, [
      randomUUID(),
      u.staff,
      role,
    ])
  const rule = async (role, operation, scope, active) => {
    const id = randomUUID()
    await q.query(`insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,$5)`, [
      id,
      role,
      operation,
      scope,
      active,
    ])
    return id
  }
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
    for (const [id, code] of [
      [adminRole, 'adm'],
      [narrowRole, 'nar'],
      [target, 'tgt'],
    ])
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        id,
        `${code}-${tag}`,
      ])
    for (const o of ops) {
      await rule(adminRole, o, 'organization', true)
      await rule(narrowRole, o, 'department', true)
    }
    const admin = await account('admin'),
      narrow = await account('narrow'),
      holder = await account('holder'),
      bystander = await account('bystander'),
      cust = await account('c', 'customer')
    await give(admin, adminRole)
    await give(narrow, narrowRole)
    await give(holder, target)
    await q.query(
      `insert into push_device(id,actor,session,platform,token_cipher) values($1,$2,$3,'ios','x')`,
      [randomUUID(), holder.p, holder.sid],
    )
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/roles'
    const call = (path, method, u, body, k, match) => {
      if (k) keys.push(k)
      return fetch(url + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(k ? { 'idempotency-key': k } : {}),
          ...(match ? { 'if-match': match } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const mk = (code, extra = {}) => ({ code: tag + code, label: 'L ' + code, active: true, ...extra })

    // Authentication and grants.
    for (const u of [null, narrow, bystander, cust]) {
      const want = u ? 403 : 401
      assert.equal((await call('', 'GET', u)).status, want)
      assert.equal((await call('/' + target, 'GET', u)).status, want)
      assert.equal((await call('', 'POST', u, mk('x'), randomUUID())).status, want)
      assert.equal(
        (
          await call(
            '/' + target + '/permissions',
            'POST',
            u,
            { grants: [], reason: 'r' },
            randomUUID(),
            '"1"',
          )
        ).status,
        want,
      )
    }
    assert.equal((await q.query('select 1 from role where code=$1', [tag + 'x'])).rowCount, 0)

    // Strict input.
    for (const b of [
      {},
      mk('a', { extra: 1 }),
      mk('a', { active: 1 }),
      mk('a', { code: 'bad code' }),
      mk('a', { label: ' ' }),
      mk('a', { department: 'nope' }),
    ])
      assert.equal((await call('', 'POST', admin, b, randomUUID())).status, 400)
    assert.equal((await call('', 'POST', admin, mk('a'))).status, 400, 'key required')
    for (const qs of ['?department=x', '?limit=0', '?x=1', '?cursor=zz'])
      assert.equal((await call(qs, 'GET', admin)).status, 400, qs)

    // Create: unknown department is 422 and keeps the key. Duplicates are 409. Replays return the saved receipt.
    const k1 = randomUUID()
    assert.equal(
      (await call('', 'POST', admin, mk('one', { department: randomUUID() }), k1)).status,
      422,
    )
    let r = await call('', 'POST', admin, mk('one', { department: base }), k1)
    assert.equal(r.status, 200, 'refused attempt kept the key')
    const one = await r.json()
    assert.deepEqual(Object.keys(one).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([one.version, one.state], [1, 'active'])
    assert.equal(
      (await (await call('', 'POST', admin, mk('one', { department: base }), k1)).json()).id,
      one.id,
    )
    assert.equal((await call('', 'POST', admin, mk('one', { department: other }), k1)).status, 409)
    assert.equal((await call('', 'POST', admin, mk('one'), randomUUID())).status, 409, 'duplicate code')
    const two = await (
      await call('', 'POST', admin, mk('two', { active: false, department: other }), randomUUID())
    ).json()
    assert.equal(two.state, 'inactive')
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='role_create' AND target=$2`,
          [admin.p, one.id],
        )
      ).rowCount,
      1,
    )

    // Read and filter.
    r = await call('/' + one.id, 'GET', admin)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'active',
      'code',
      'created_at',
      'department',
      'id',
      'label',
      'updated_at',
      'version',
    ])
    assert.equal(rec.department, base)
    assert.equal((await call('/' + randomUUID(), 'GET', admin)).status, 404)
    const inBase = await (await call('?department=' + base, 'GET', admin)).json()
    assert.deepEqual(
      inBase.items.map((x) => x.id),
      [one.id],
    )
    const cur = (await (await call('?limit=1', 'GET', admin)).json()).next_cursor
    assert.ok(cur)
    assert.equal(
      (await call('?limit=1&department=' + base + '&cursor=' + cur, 'GET', admin)).status,
      400,
      'cursor bound to filters',
    )

    // Replace the grant set.
    const g1 = await rule(target, 'get_catalog', 'own', true),
      g2 = await rule(target, 'get_tasks', 'department', true),
      g3 = await rule(target, 'post_tasks', 'department', false),
      foreign = await rule(narrowRole, 'zzz', 'own', true)
    const perm = (grants, k, match, reason = 'quarterly review', u = admin) =>
      call('/' + target + '/permissions', 'POST', u, { grants, reason }, k, match)
    const active = async () =>
      (
        await q.query('select id from grant_rule where role=$1 AND active order by id', [target])
      ).rows.map((x) => x.id)
    const before = await active()
    const ver = (await (await call('/' + target, 'GET', admin)).json()).version
    assert.equal(ver, 1)

    for (const bad of [
      perm('x', randomUUID(), '"1"'),
      perm([g1, g1], randomUUID(), '"1"'),
      perm([g1], randomUUID(), '"1"', ' '),
      perm([g1], randomUUID(), null),
      perm([g1], randomUUID(), '1'),
      perm([g1], null, '"1"'),
    ])
      assert.equal((await bad).status, 400)
    assert.equal((await perm([g1], randomUUID(), '"9"')).status, 412)
    assert.equal((await perm([foreign], randomUUID(), '"1"')).status, 422)
    assert.equal((await perm([randomUUID()], randomUUID(), '"1"')).status, 422)
    assert.equal(
      (
        await call(
          '/' + randomUUID() + '/permissions',
          'POST',
          admin,
          { grants: [], reason: 'r' },
          randomUUID(),
          '"1"',
        )
      ).status,
      404,
    )
    assert.deepEqual(await active(), before, 'refusals changed nothing')
    assert.equal(
      (await q.query('select revoked_at from session_record where id=$1', [holder.sid])).rows[0]
        .revoked_at,
      null,
    )

    const k = randomUUID()
    r = await perm([g3, g1], k, '"1"')
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual([rc.id, rc.version, rc.state, rc.related], [target, 2, 'active', [g1, g3].sort()])
    assert.equal(r.headers.get('etag'), '"2"')
    assert.deepEqual(await active(), [g1, g3].sort())
    assert.equal((await call('/' + target, 'GET', admin).then((x) => x.json())).version, 2)
    assert.equal(
      (await q.query('select active from grant_rule where id=$1', [foreign])).rows[0].active,
      true,
      'other roles untouched',
    )

    // Holders lose their sessions and push registrations, others keep theirs.
    assert.ok(
      (await q.query('select revoked_at from session_record where id=$1', [holder.sid])).rows[0]
        .revoked_at,
    )
    assert.equal(
      (
        await q.query('select count(*)::int n from push_device where actor=$1 AND revoked_at IS NULL', [
          holder.p,
        ])
      ).rows[0].n,
      0,
    )
    assert.equal(
      (await q.query('select revoked_at from session_record where id=$1', [bystander.sid])).rows[0]
        .revoked_at,
      null,
    )

    // The audit trail records old and new scopes and the reason.
    const audit = (
      await q.query(
        `select before_data,after_data,reason from audit_event where action='role_permissions_replace' AND target=$1`,
        [target],
      )
    ).rows
    assert.equal(audit.length, 1)
    assert.deepEqual(audit[0].before_data.grants.map((x) => x.id).sort(), before)
    assert.deepEqual(audit[0].after_data.grants.map((x) => x.id).sort(), [g1, g3].sort())
    assert.ok(audit[0].after_data.grants.every((x) => x.operation && x.scope))
    assert.equal(audit[0].reason, 'quarterly review')
    assert.equal(audit[0].after_data.sessions_revoked, 1)

    // Same key and content replays the saved receipt even though the version moved on. Other content conflicts.
    const again = await perm([g3, g1], k, '"1"')
    assert.equal(again.status, 200)
    assert.deepEqual(await again.json(), rc)
    assert.equal((await perm([g2], k, '"1"')).status, 409)
    assert.equal((await perm([g1], randomUUID(), '"1"')).status, 412, 'a stale version is refused')

    // An empty set revokes everything.
    r = await perm([], randomUUID(), '"2"')
    assert.equal(r.status, 200)
    const empty = await r.json()
    assert.equal(empty.version, 3)
    assert.equal('related' in empty, false)
    assert.deepEqual(await active(), [])

    // Role grants take effect live for the admin role holder.
    await q.query('update staff_role set ends=now() where staff=$1', [admin.staff])
    assert.equal((await call('/' + one.id, 'GET', admin)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const roles = [adminRole, narrowRole, target]
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from role where code like $1', [tag + '%'])
    await run('delete from push_device where actor=any($1)', [made])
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
