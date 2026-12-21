require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('lookups: Super Admin manages bilingual reference options', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'lk' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    adminRole = randomUUID(),
    deptRole = randomUUID(),
    made = [],
    keys = [],
    family = 'f' + tag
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
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      base,
      tag + 'b',
    ])
    for (const [id, c] of [
      [adminRole, 'adm'],
      [deptRole, 'dep'],
    ])
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [id, `${c}-${tag}`])
    for (const op of ['get_lookups', 'get_lookups_id', 'post_lookups'])
      for (const [role, scope] of [
        [adminRole, 'organization'],
        [deptRole, 'department'],
      ])
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
          [randomUUID(), role, op, scope],
        )
    const admin = await account('admin'),
      narrow = await account('narrow'),
      nobody = await account('nobody'),
      cust = await account('c', 'customer')
    await give(admin, adminRole)
    await give(narrow, deptRole)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/lookups'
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
    const mk = (o = {}) => ({
      family,
      code: 'c' + randomBytes(3).toString('hex'),
      label_en: 'Alpha',
      label_ar: 'ألفا',
      active: true,
      ...o,
    })
    const post = (body, u = admin, k = randomUUID()) => call('', 'POST', u, body, k)

    // Access.
    assert.equal((await call('', 'GET')).status, 401)
    for (const u of [narrow, nobody, cust]) {
      assert.equal((await call('', 'GET', u)).status, u === cust ? 403 : 403, 'list')
      assert.equal((await post(mk(), u)).status, 403, 'create')
      assert.equal((await call('/' + randomUUID(), 'GET', u)).status, 403, 'read')
    }
    assert.equal((await post(mk(), null)).status, 401)

    // Validation.
    for (const bad of [
      null,
      [],
      {},
      mk({ extra: 1 }),
      mk({ family: 'Bad' }),
      mk({ family: '' }),
      mk({ code: 'UPPER' }),
      mk({ code: '' }),
      mk({ label_en: '  ' }),
      mk({ label_ar: 5 }),
      mk({ label_en: 'x'.repeat(201) }),
      mk({ active: 'yes' }),
      mk({ active: undefined }),
      mk({ parent: 'nope' }),
    ])
      assert.equal((await post(bad)).status, 400, JSON.stringify(bad))
    assert.equal((await call('', 'POST', admin, mk())).status, 400, 'key required')
    for (const bad of ['?parent=x', '?limit=0', '?cursor=zz'])
      assert.equal((await call(bad, 'GET', admin)).status, 400, bad)
    assert.equal((await call('/nope', 'GET', admin)).status, 400)
    assert.equal((await call('/' + randomUUID(), 'GET', admin)).status, 404)

    // Create, replay, conflict.
    const a = mk({ code: 'a' + tag })
    const k1 = randomUUID()
    const r1 = await post(a, admin, k1)
    assert.equal(r1.status, 200)
    const rec = await r1.json()
    assert.deepEqual([rec.version, rec.state], [1, 'active'])
    assert.equal(r1.headers.get('etag'), '"1"')
    assert.deepEqual(await (await post(a, admin, k1)).json(), rec, 'replay')
    assert.equal(
      (await post(mk({ code: 'zz' + tag }), admin, k1)).status,
      409,
      'key reuse with other content',
    )
    const dup = await post({ ...a, label_en: 'Other' })
    assert.deepEqual([dup.status, (await dup.json()).code], [409, 'DUPLICATE_LOOKUP'])
    assert.equal((await post({ ...a, family: family + 'x' })).status, 200, 'same code in another family')
    const off = await (await post(mk({ active: false }))).json()
    assert.equal(off.state, 'inactive')

    // Read back.
    const rd = await call('/' + rec.id, 'GET', admin)
    assert.equal(rd.status, 200)
    assert.equal(rd.headers.get('cache-control'), 'no-store')
    const row = await rd.json()
    assert.deepEqual(
      Object.keys(row).sort(),
      ['active', 'code', 'created_at', 'family', 'id', 'label_ar', 'label_en', 'updated_at', 'version'],
      'parent is omitted when unset',
    )
    assert.deepEqual([row.label_ar, row.active, row.family], ['ألفا', true, family])
    assert.equal(row.label_en, 'Alpha')

    // Parents. A model needs a make. Other families need a parent of their own family.
    const make = await (await post(mk({ family: 'make', code: 'm' + tag }))).json()
    const model = await post(mk({ family: 'model', code: 'o' + tag, parent: make.id }))
    assert.equal(model.status, 200)
    const modelId = (await model.json()).id
    const refuse = async (body, status, c) => {
      const r = await post(body)
      assert.deepEqual([r.status, (await r.json()).code], [status, c], JSON.stringify(body))
    }
    await refuse(mk({ family: 'model', code: 'p' + tag }), 422, 'INVALID_PARENT')
    await refuse(mk({ family: 'model', code: 'p' + tag, parent: rec.id }), 422, 'INVALID_PARENT')
    await refuse(mk({ parent: randomUUID() }), 422, 'UNKNOWN_PARENT')
    await refuse(mk({ parent: make.id }), 422, 'INVALID_PARENT')
    const child = await (await post(mk({ parent: rec.id }))).json()
    const kid = await (await call('/' + child.id, 'GET', admin)).json()
    assert.equal(kid.parent, rec.id)

    // Listing, filter, paging.
    const all = []
    let cursor
    for (let i = 0; i < 100; i++) {
      const pg = await (
        await call('?limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''), 'GET', admin)
      ).json()
      all.push(...pg.items)
      cursor = pg.next_cursor
      if (!cursor) break
    }
    for (const id of [rec.id, off.id, make.id, modelId, child.id])
      assert.ok(
        all.some((x) => x.id === id),
        id,
      )
    const kids = await (await call('?parent=' + rec.id, 'GET', admin)).json()
    assert.deepEqual(
      kids.items.map((x) => x.id),
      [child.id],
    )
    const first = await (await call('?limit=1', 'GET', admin)).json()
    assert.equal(first.items.length, 1)
    assert.ok(first.next_cursor)
    assert.equal(
      (
        await call(
          '?parent=' + rec.id + '&cursor=' + encodeURIComponent(first.next_cursor),
          'GET',
          admin,
        )
      ).status,
      400,
    )
    assert.deepEqual(
      (await (await call('?updated_after=2999-01-01T00:00:00Z', 'GET', admin)).json()).items,
      [],
    )

    // Concurrent creates of one code: one row.
    const same = mk({ code: 'race' + tag })
    const res = await Promise.all([post(same), post(same), post(same)])
    assert.deepEqual(res.map((r) => r.status).sort(), [200, 409, 409])
    assert.equal(
      (
        await q.query('select count(*)::int c from lookup where family=$1 AND code=$2', [
          family,
          same.code,
        ])
      ).rows[0].c,
      1,
    )
    assert.equal(
      (
        await q.query(
          `select count(*)::int c from audit_event where action='lookup_create' AND actor=$1`,
          [admin.p],
        )
      ).rows[0].c >= 5,
      true,
    )

    // Grants are live.
    await q.query(`update grant_rule set active=false where role=$1 AND operation='post_lookups'`, [
      adminRole,
    ])
    assert.equal((await post(mk())).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run(`delete from audit_event where actor=any($1)`, [made])
    await run(`delete from lookup where code like $1 AND parent is not null`, ['%' + tag + '%'])
    await run(`delete from lookup where family in ($1,$2) OR code like $3`, [
      family,
      family + 'x',
      '%' + tag + '%',
    ])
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
