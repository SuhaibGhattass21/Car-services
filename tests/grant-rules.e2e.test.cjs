require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('grant rules need an organization grant and a real operation', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'gt' + randomUUID().slice(0, 8),
    base = randomUUID(),
    adminRole = randomUUID(),
    narrowRole = randomUUID(),
    target = randomUUID(),
    ops = ['get_grant_rules', 'get_grant_rules_id', 'post_grant_rules'],
    made = [],
    keys = []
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
    if (kind !== 'customer')
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, base],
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
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'d','D',true)`, [
      base,
      tag + 'base',
    ])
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
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'organization',true)`,
        [randomUUID(), adminRole, o],
      )
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'department',true)`,
        [randomUUID(), narrowRole, o],
      )
    }
    const admin = await account('admin'),
      narrow = await account('narrow'),
      nobody = await account('nobody'),
      cust = await account('c', 'customer')
    await give(admin, adminRole)
    await give(narrow, narrowRole)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/grant-rules'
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
      role: target,
      operation: 'get_catalog_lookups',
      scope: 'own',
      active: true,
      ...extra,
    })
    const count = async () =>
      (await q.query('select count(*)::int n from grant_rule where role=$1', [target])).rows[0].n

    for (const u of [null, narrow, nobody, cust]) {
      const want = u ? 403 : 401
      assert.equal((await call('', 'GET', u)).status, want)
      assert.equal((await call('/' + randomUUID(), 'GET', u)).status, want)
      assert.equal((await call('', 'POST', u, mk(), randomUUID())).status, want)
    }
    assert.equal(await count(), 0)

    // Strict input. An operation must exist in the contract.
    for (const b of [
      {},
      mk({ extra: 1 }),
      mk({ scope: 'galaxy' }),
      mk({ active: 'y' }),
      mk({ role: 'nope' }),
      mk({ operation: '' }),
      mk({ operation: 5 }),
    ])
      assert.equal((await call('', 'POST', admin, b, randomUUID())).status, 400)
    assert.equal((await call('', 'POST', admin, mk())).status, 400, 'key required')
    const unknownOp = await call('', 'POST', admin, mk({ operation: 'get_everything' }), randomUUID())
    assert.equal(unknownOp.status, 422)
    assert.equal((await unknownOp.json()).code, 'UNKNOWN_OPERATION')
    assert.equal(await count(), 0)

    // Create. An unknown role is 422 and keeps the key. A duplicate is 409. Replays return the saved receipt.
    const k1 = randomUUID()
    assert.equal((await call('', 'POST', admin, mk({ role: randomUUID() }), k1)).status, 422)
    let r = await call('', 'POST', admin, mk(), k1)
    assert.equal(r.status, 200, 'the refused attempt kept the key')
    const one = await r.json()
    assert.deepEqual(Object.keys(one).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([one.version, one.state], [1, 'active'])
    assert.equal(r.headers.get('etag'), '"1"')
    assert.deepEqual(await (await call('', 'POST', admin, mk(), k1)).json(), one)
    assert.equal((await call('', 'POST', admin, mk({ scope: 'department' }), k1)).status, 409)
    const dup = await call('', 'POST', admin, mk({ active: false }), randomUUID())
    assert.equal(dup.status, 409)
    assert.equal((await dup.json()).code, 'DUPLICATE_GRANT')
    assert.equal(await count(), 1)
    const two = await (
      await call(
        '',
        'POST',
        admin,
        mk({ operation: 'get_departments', scope: 'organization', active: false }),
        randomUUID(),
      )
    ).json()
    assert.equal(two.state, 'inactive')
    assert.equal(
      (
        await q.query(
          `select after_data from audit_event where action='grant_rule_create' AND target=$1`,
          [one.id],
        )
      ).rows[0].after_data.operation,
      'get_catalog_lookups',
    )

    // Read back and filter.
    r = await call('/' + one.id, 'GET', admin)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'active',
      'created_at',
      'id',
      'operation',
      'role',
      'scope',
      'updated_at',
      'version',
    ])
    assert.deepEqual([rec.role, rec.scope], [target, 'own'])
    assert.equal((await call('/' + randomUUID(), 'GET', admin)).status, 404)
    assert.equal((await call('/zzz', 'GET', admin)).status, 400)
    const mine = await (await call('?role=' + target, 'GET', admin)).json()
    assert.deepEqual(
      mine.items.map((x) => x.id),
      [one.id, two.id],
    )
    const page = await (await call('?role=' + target + '&limit=1', 'GET', admin)).json()
    assert.equal(page.items.length, 1)
    const next = await (
      await call('?role=' + target + '&limit=1&cursor=' + page.next_cursor, 'GET', admin)
    ).json()
    assert.deepEqual([page.items[0].id, next.items[0].id], [one.id, two.id])
    assert.equal(next.next_cursor, undefined)
    assert.equal(
      (await call('?limit=1&cursor=' + page.next_cursor, 'GET', admin)).status,
      400,
      'cursor bound to the role filter',
    )
    for (const qs of ['?role=x', '?limit=0', '?x=1'])
      assert.equal((await call(qs, 'GET', admin)).status, 400)

    // A new active rule applies at once to holders of the role.
    const holder = await account('holder')
    await give(holder, target)
    const me = (u) =>
      fetch(url.replace('/grant-rules', '/auth/me'), {
        headers: { authorization: 'Bearer ' + u.token },
      }).then((x) => x.json())
    assert.deepEqual((await me(holder)).permissions, ['get_catalog_lookups'])
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const roles = [adminRole, narrowRole, target]
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=$1', [base])
    await q.end().catch(() => {})
  }
})
