require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('departments need an organization grant', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'dt' + randomUUID().slice(0, 8),
    base = randomUUID(),
    adminRole = randomUUID(),
    deptRole = randomUUID(),
    ops = ['get_departments', 'get_departments_id', 'post_departments'],
    made = [],
    keys = []
  let app
  const account = async (name, kind = 'staff') => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url')
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : `${name}-${tag}`,
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
    ])
    const staff = randomUUID()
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
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      base,
      tag + 'base',
    ])
    for (const [id, code] of [
      [adminRole, 'adm'],
      [deptRole, 'dep'],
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
        [randomUUID(), deptRole, o],
      )
    }
    const admin = await account('admin'),
      narrow = await account('narrow'),
      nobody = await account('nobody'),
      cust = await account('c', 'customer')
    await give(admin, adminRole)
    await give(narrow, deptRole)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/departments'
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
    const mk = (code, extra = {}) => ({
      code: tag + code,
      name_ar: 'ar ' + code,
      name_en: 'en ' + code,
      active: true,
      ...extra,
    })

    // No session is 401. Without an organization grant every operation is 403.
    for (const [path, method, body] of [
      ['', 'GET'],
      ['/' + base, 'GET'],
      ['', 'POST', mk('x')],
    ])
      assert.equal(
        (await call(path, method, null, body, method === 'POST' ? randomUUID() : undefined)).status,
        401,
      )
    for (const u of [narrow, nobody, cust])
      for (const [path, method, body] of [
        ['', 'GET'],
        ['/' + base, 'GET'],
        ['', 'POST', mk('x')],
      ])
        assert.equal(
          (await call(path, method, u, body, method === 'POST' ? randomUUID() : undefined)).status,
          403,
        )
    assert.equal((await q.query('select 1 from department where code=$1', [tag + 'x'])).rowCount, 0)

    // Input is strict.
    for (const bad of [
      {},
      mk('a', { extra: 1 }),
      mk('a', { active: 'yes' }),
      mk('a', { code: 'has space' }),
      mk('a', { name_en: '  ' }),
      mk('a', { code: '' }),
    ])
      assert.equal((await call('', 'POST', admin, bad, randomUUID())).status, 400)
    assert.equal((await call('', 'POST', admin, mk('a'))).status, 400, 'key required')
    assert.equal((await call('/nope', 'GET', admin)).status, 400)
    for (const qs of ['?limit=0', '?limit=101', '?x=1', '?updated_after=today', '?cursor=zz'])
      assert.equal((await call(qs, 'GET', admin)).status, 400, qs)

    // Create, read back and list.
    const k1 = randomUUID()
    let r = await call('', 'POST', admin, mk('one'), k1)
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([rc.version, rc.state], [1, 'active'])
    assert.equal(r.headers.get('etag'), '"1"')
    const inactive = await (
      await call('', 'POST', admin, mk('two', { active: false }), randomUUID())
    ).json()
    assert.equal(inactive.state, 'inactive')
    const third = await (
      await call('', 'POST', admin, mk('three', { name_ar: '  مرحبا ' }), randomUUID())
    ).json()
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='department_create' AND target=$2`,
          [admin.p, rc.id],
        )
      ).rowCount,
      1,
    )

    r = await call('/' + rc.id, 'GET', admin)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'active',
      'code',
      'created_at',
      'id',
      'name_ar',
      'name_en',
      'updated_at',
      'version',
    ])
    assert.deepEqual([rec.code, rec.name_en, rec.active], [tag + 'one', 'en one', true])
    assert.equal(
      (await call('/' + third.id, 'GET', admin).then((x) => x.json())).name_ar,
      'مرحبا',
      'trimmed',
    )
    assert.equal((await call('/' + randomUUID(), 'GET', admin)).status, 404)

    // Paging walks all rows once. The cursor is bound to its filters.
    const seen = []
    let cursor
    do {
      const page = await (
        await call('?limit=2' + (cursor ? '&cursor=' + cursor : ''), 'GET', admin)
      ).json()
      seen.push(...page.items.map((i) => i.id))
      cursor = page.next_cursor
    } while (cursor)
    assert.equal(new Set(seen).size, seen.length)
    for (const id of [rc.id, inactive.id, third.id]) assert.ok(seen.includes(id))
    assert.ok(
      seen.indexOf(rc.id) < seen.indexOf(inactive.id) &&
        seen.indexOf(inactive.id) < seen.indexOf(third.id),
    )
    const first = (await (await call('?limit=1', 'GET', admin)).json()).next_cursor
    assert.equal(
      (await call('?limit=1&updated_after=2020-01-01T00:00:00Z&cursor=' + first, 'GET', admin)).status,
      400,
    )

    // A taken code is 409 and keeps the key usable. Same key and content replays. Other content conflicts.
    const k2 = randomUUID()
    assert.equal((await call('', 'POST', admin, mk('one', { name_en: 'again' }), k2)).status, 409)
    assert.equal(
      (await call('', 'POST', admin, mk('four'), k2)).status,
      200,
      'the failed attempt kept the key',
    )
    const again = await call('', 'POST', admin, mk('four'), k2)
    assert.equal(again.status, 200)
    assert.equal(
      (await q.query('select count(*)::int n from department where code=$1', [tag + 'four'])).rows[0].n,
      1,
    )
    assert.equal((await call('', 'POST', admin, mk('five'), k2)).status, 409)
    assert.equal((await q.query('select 1 from department where code=$1', [tag + 'five'])).rowCount, 0)
    // The replayed receipt is the one saved the first time.
    const replayed = await (await call('', 'POST', admin, mk('four'), k2)).json()
    assert.equal(
      (await q.query('select id from department where code=$1', [tag + 'four'])).rows[0].id,
      replayed.id,
    )

    // Grants are live: deactivating the rule or ending the role takes effect on the next call.
    await q.query(`update grant_rule set active=false where role=$1 AND operation='get_departments'`, [
      adminRole,
    ])
    assert.equal((await call('', 'GET', admin)).status, 403)
    assert.equal((await call('/' + rc.id, 'GET', admin)).status, 200)
    await q.query('update staff_role set ends=now() where staff=$1', [admin.staff])
    assert.equal((await call('/' + rc.id, 'GET', admin)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from department where code like $1 AND id<>$2', [tag + '%', base])
    await run('delete from staff_role where role=any($1)', [[adminRole, deptRole]])
    await run('delete from grant_rule where role=any($1)', [[adminRole, deptRole]])
    await run('delete from role where id=any($1)', [[adminRole, deptRole]])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=$1', [base])
    await q.end().catch(() => {})
  }
})
