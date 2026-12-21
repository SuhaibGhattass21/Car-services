require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('bundle items: Super Admin groups services into bundles', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'bi' + randomUUID().slice(0, 8),
    base = randomUUID(),
    adminRole = randomUUID(),
    deptRole = randomUUID(),
    made = [],
    keys = [],
    staffIds = [],
    lookups = [],
    services = [],
    templates = [],
    policy = randomUUID()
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
  const lookup = async (family, active = true) => {
    const id = randomUUID()
    lookups.push(id)
    await q.query(
      `insert into lookup(id,family,code,label_en,label_ar,active) values($1,$2,$3,'x','x',$4)`,
      [id, family, 'c' + id.slice(0, 8), active],
    )
    return id
  }
  let category, workflow, intake, qc
  const service = async (active = true) => {
    const id = randomUUID()
    services.push(id)
    await q.query(
      `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,$8)`,
      [id, 's' + id.slice(0, 8), category, workflow, intake, qc, policy, active],
    )
    return id
  }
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
    for (const op of ['get_bundle_items', 'get_bundle_items_id', 'post_bundle_items']) {
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'organization',true)`,
        [randomUUID(), adminRole, op],
      )
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'department',true)`,
        [randomUUID(), deptRole, op],
      )
    }
    category = await lookup('category')
    for (const kind of ['workflow', 'intake', 'qc']) {
      const id = randomUUID()
      templates.push(id)
      await q.query(
        `insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}','published')`,
        [id, kind, 't' + id.slice(0, 8)],
      )
      if (kind === 'workflow') workflow = id
      else if (kind === 'intake') intake = id
      else qc = id
    }
    await q.query(
      `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','draft')`,
      [policy, 'f' + tag],
    )
    const admin = await account('admin'),
      narrow = await account('narrow'),
      nobody = await account('nobody'),
      cust = await account('c', 'customer')
    await give(admin, adminRole)
    await give(narrow, deptRole)
    const b1 = await lookup('bundle'),
      b2 = await lookup('bundle'),
      off = await lookup('bundle', false),
      notBundle = await lookup('color')
    const s1 = await service(),
      s2 = await service(),
      s3 = await service(),
      dead = await service(false)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/bundle-items'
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
    const post = (b, u = admin, k = randomUUID()) => call('', 'POST', u, b, k)

    // Only an organization grant opens it.
    for (const [path, method, body] of [
      ['', 'GET'],
      ['/' + b1, 'GET'],
      ['', 'POST', { bundle: b1, service: s1 }],
    ])
      assert.equal(
        (await call(path, method, null, body, method === 'POST' ? randomUUID() : undefined)).status,
        401,
      )
    for (const u of [narrow, nobody, cust])
      for (const [path, method, body] of [
        ['', 'GET'],
        ['/' + b1, 'GET'],
        ['', 'POST', { bundle: b1, service: s1 }],
      ])
        assert.equal(
          (await call(path, method, u, body, method === 'POST' ? randomUUID() : undefined)).status,
          403,
        )
    assert.equal((await q.query('select 1 from bundle_item where bundle=$1', [b1])).rowCount, 0)

    // Input is strict.
    for (const bad of [
      {},
      { bundle: b1 },
      { service: s1 },
      { bundle: b1, service: s1, extra: 1 },
      { bundle: 'x', service: s1 },
      { bundle: b1, service: 5 },
    ])
      assert.equal((await post(bad)).status, 400)
    assert.equal(
      (await call('', 'POST', admin, { bundle: b1, service: s1 })).status,
      400,
      'key required',
    )
    assert.equal((await call('/nope', 'GET', admin)).status, 400)
    for (const qs of [
      '?limit=0',
      '?x=1',
      '?bundle=zz',
      '?service=1',
      '?cursor=zz',
      '?updated_after=today',
    ])
      assert.equal((await call(qs, 'GET', admin)).status, 400, qs)

    // References must be real. Refusals keep the key usable.
    const kr = randomUUID()
    for (const bad of [
      { bundle: randomUUID(), service: s1 },
      { bundle: off, service: s1 },
      { bundle: notBundle, service: s1 },
      { bundle: category, service: s1 },
      { bundle: b1, service: randomUUID() },
      { bundle: b1, service: dead },
    ])
      assert.equal((await post(bad, admin, kr)).status, 422, JSON.stringify(bad))
    assert.equal((await q.query('select 1 from dedup where key=$1', [kr])).rowCount, 0)

    // Create, replay, duplicates. A service can sit in several bundles.
    const body = { bundle: b1, service: s1 }
    let r = await post(body, admin, kr)
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([rc.version, rc.state], [1, 'active'])
    assert.equal(r.headers.get('etag'), '"1"')
    assert.deepEqual(await (await post(body, admin, kr)).json(), rc, 'replay')
    assert.equal(
      (await post({ bundle: b1, service: s2 }, admin, kr)).status,
      409,
      'same key, other content',
    )
    assert.equal((await post(body)).status, 409, 'already in the bundle')
    assert.equal(
      (await q.query('select count(*)::int n from bundle_item where bundle=$1 AND service=$2', [b1, s1]))
        .rows[0].n,
      1,
    )
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='bundle_item_create' AND target=$2`,
          [admin.p, rc.id],
        )
      ).rowCount,
      1,
    )
    const second = await (await post({ bundle: b1, service: s2 })).json()
    const third = await (await post({ bundle: b2, service: s1 })).json()
    // Concurrent attempts for one pair create one row.
    const racing = await Promise.all([1, 2, 3].map(() => post({ bundle: b2, service: s3 })))
    assert.deepEqual(racing.map((x) => x.status).sort(), [200, 409, 409])

    // Read back and list.
    r = await call('/' + rc.id, 'GET', admin)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'bundle',
      'created_at',
      'id',
      'service',
      'updated_at',
      'version',
    ])
    assert.deepEqual([rec.bundle, rec.service], [b1, s1])
    assert.equal((await call('/' + randomUUID(), 'GET', admin)).status, 404)
    const ids = async (qs = '') => {
      const seen = []
      let cursor
      do {
        const page = await (
          await call('?limit=2' + qs + (cursor ? '&cursor=' + cursor : ''), 'GET', admin)
        ).json()
        seen.push(...page.items.map((i) => i.id))
        cursor = page.next_cursor
      } while (cursor)
      assert.equal(new Set(seen).size, seen.length)
      return seen
    }
    const racer = (await q.query('select id from bundle_item where bundle=$1 AND service=$2', [b2, s3]))
      .rows[0].id
    assert.deepEqual(
      (await ids()).filter((i) => [rc.id, second.id, third.id, racer].includes(i)).sort(),
      [rc.id, second.id, third.id, racer].sort(),
    )
    assert.deepEqual((await ids('&bundle=' + b1)).sort(), [rc.id, second.id].sort())
    assert.deepEqual((await ids('&service=' + s1)).sort(), [rc.id, third.id].sort())
    assert.deepEqual(await ids('&bundle=' + b2 + '&service=' + s1), [third.id])
    assert.deepEqual(await ids('&bundle=' + randomUUID()), [])
    const c1 = (await (await call('?limit=1', 'GET', admin)).json()).next_cursor
    assert.equal((await call('?limit=1&bundle=' + b1 + '&cursor=' + c1, 'GET', admin)).status, 400)

    // Grants are live.
    await q.query(`update grant_rule set active=false where role=$1 AND operation='post_bundle_items'`, [
      adminRole,
    ])
    assert.equal((await post({ bundle: b2, service: s2 })).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from bundle_item where service=any($1)', [services])
    await run('delete from service where id=any($1)', [services])
    await run('delete from template where id=any($1)', [templates])
    await run('delete from policy where id=$1', [policy])
    await run('delete from lookup where id=any($1)', [lookups])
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
