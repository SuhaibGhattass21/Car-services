require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('eligibilities: Super Admin says which vehicles a service fits', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'el' + randomUUID().slice(0, 8),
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
  let app, category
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
  const lookup = async (family, o = {}) => {
    const id = randomUUID()
    lookups.push(id)
    await q.query(
      `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,'x','x',$5)`,
      [id, family, 'c' + id.slice(0, 8), o.parent ?? null, o.active ?? true],
    )
    return id
  }
  let workflow, intake, qc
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
    for (const op of ['get_eligibilities', 'get_eligibilities_id', 'post_eligibilities']) {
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
    const make1 = await lookup('make'),
      make2 = await lookup('make'),
      deadMake = await lookup('make', { active: false }),
      model1 = await lookup('model', { parent: make1 }),
      model1b = await lookup('model', { parent: make1 }),
      model2 = await lookup('model', { parent: make2 }),
      deadModel = await lookup('model', { parent: make1, active: false }),
      color = await lookup('color')
    const s1 = await service(),
      s2 = await service(),
      idle = await service(false)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/eligibilities'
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
    const get = (path, u = admin) => call(path, 'GET', u)
    const mk = (extra = {}) => ({ service: s1, make: make1, ...extra })

    // Only an organization grant opens it.
    for (const [path, method, body] of [
      ['', 'GET'],
      ['/' + base, 'GET'],
      ['', 'POST', mk()],
    ])
      assert.equal(
        (await call(path, method, null, body, method === 'POST' ? randomUUID() : undefined)).status,
        401,
      )
    for (const u of [narrow, nobody, cust])
      for (const [path, method, body] of [
        ['', 'GET'],
        ['/' + base, 'GET'],
        ['', 'POST', mk()],
      ])
        assert.equal(
          (await call(path, method, u, body, method === 'POST' ? randomUUID() : undefined)).status,
          403,
        )
    assert.equal((await q.query('select 1 from eligibility where service=$1', [s1])).rowCount, 0)

    // Input is strict.
    for (const bad of [
      {},
      { service: s1 },
      mk({ extra: 1 }),
      mk({ make: 'x' }),
      mk({ model: 5 }),
      mk({ from_year: '2010' }),
      mk({ from_year: 2010.5 }),
      mk({ from_year: 1800 }),
      mk({ to_year: 2200 }),
      mk({ from_year: 2020, to_year: 2010 }),
    ])
      assert.equal((await post(bad)).status, 400)
    assert.equal((await call('', 'POST', admin, mk())).status, 400, 'key required')
    assert.equal((await get('/nope')).status, 400)
    for (const qs of ['?limit=0', '?x=1', '?service=zz', '?make=1', '?model=zz', '?cursor=zz'])
      assert.equal((await get(qs)).status, 400, qs)

    // References must be real and consistent. Refusals keep the key usable.
    const kr = randomUUID()
    for (const bad of [
      mk({ service: randomUUID() }),
      mk({ make: randomUUID() }),
      mk({ make: deadMake }),
      mk({ make: color }),
      mk({ make: model1 }),
      mk({ model: randomUUID() }),
      mk({ model: deadModel }),
      mk({ model: color }),
      mk({ model: model2 }), // belongs to another make
      mk({ make: make2, model: model1 }),
    ])
      assert.equal((await post(bad, admin, kr)).status, 422, JSON.stringify(bad))
    assert.equal((await q.query('select 1 from dedup where key=$1', [kr])).rowCount, 0)

    // Create, replay, and read back. A service may be prepared before it is switched on.
    const body = mk({ from_year: 2010, to_year: 2015 })
    let r = await post(body, admin, kr)
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([rc.version, rc.state], [1, 'active'])
    assert.equal(r.headers.get('etag'), '"1"')
    assert.deepEqual(await (await post(body, admin, kr)).json(), rc, 'replay')
    assert.equal(
      (await post(mk({ from_year: 2000, to_year: 2001 }), admin, kr)).status,
      409,
      'same key, other content',
    )
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='eligibility_create' AND target=$2`,
          [admin.p, rc.id],
        )
      ).rowCount,
      1,
    )
    const prepared = await post({ service: idle, make: make1 })
    assert.equal(prepared.status, 200)
    r = await get('/' + rc.id)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'created_at',
      'from_year',
      'id',
      'make',
      'service',
      'to_year',
      'updated_at',
      'version',
    ])
    assert.deepEqual([rec.service, rec.make, rec.from_year, rec.to_year], [s1, make1, 2010, 2015])
    const open = await (await get('/' + (await prepared.json()).id)).json()
    for (const k of ['model', 'from_year', 'to_year']) assert.ok(!(k in open), k + ' omitted when unset')
    assert.equal((await get('/' + randomUUID())).status, 404)

    // Year ranges for the same service, make and model may not overlap. An open end counts as unbounded.
    const clash = async (extra, status, label) =>
      assert.equal((await post(mk(extra))).status, status, label)
    await clash({ from_year: 2015, to_year: 2020 }, 409, 'touching at 2015')
    await clash({ from_year: 2012 }, 409, 'open end reaches into the range')
    await clash({ to_year: 2010 }, 409, 'open start reaches into the range')
    await clash({}, 409, 'no bounds covers everything')
    await clash({ from_year: 2011, to_year: 2012 }, 409, 'inside')
    await clash({ from_year: 2005, to_year: 2020 }, 409, 'around')
    await clash({ from_year: 2016, to_year: 2020 }, 200, 'right after')
    await clash({ to_year: 2009 }, 200, 'open start, before')
    await clash({ from_year: 2021 }, 200, 'open end, after')
    await clash({ model: model1 }, 200, 'a model is its own series')
    await clash({ model: model1b, from_year: 2012 }, 200, 'another model')
    await clash({ model: model1, from_year: 2012 }, 409, 'same model overlaps')
    assert.equal(
      (await post({ service: s2, make: make1, from_year: 2012 })).status,
      200,
      'another service',
    )
    assert.equal((await post({ service: s1, make: make2, model: model2 })).status, 200, 'another make')
    // Concurrent identical attempts create one row.
    const racing = await Promise.all(
      [1, 2, 3].map(() => post({ service: s2, make: make2, from_year: 1990, to_year: 2000 })),
    )
    assert.deepEqual(racing.map((x) => x.status).sort(), [200, 409, 409])
    assert.equal(
      (
        await q.query('select count(*)::int n from eligibility where service=$1 AND make=$2', [
          s2,
          make2,
        ])
      ).rows[0].n,
      1,
    )

    // Listing, filters and paging.
    const ids = async (qs = '') => {
      const seen = []
      let cursor
      do {
        const page = await (await get('?limit=3' + qs + (cursor ? '&cursor=' + cursor : ''))).json()
        seen.push(...page.items.map((i) => i.id))
        cursor = page.next_cursor
      } while (cursor)
      assert.equal(new Set(seen).size, seen.length)
      return seen
    }
    const count = async (qs) => (await ids(qs)).length
    assert.equal(await count('&service=' + s1), 7)
    assert.equal(await count('&service=' + s2), 2)
    assert.equal(await count('&service=' + s1 + '&make=' + make2), 1)
    assert.equal(await count('&service=' + s1 + '&model=' + model1), 1)
    assert.equal(await count('&service=' + randomUUID()), 0)
    assert.ok((await ids('&service=' + s1)).includes(rc.id))
    const c1 = (await (await get('?limit=1')).json()).next_cursor
    assert.equal((await get('?limit=1&service=' + s1 + '&cursor=' + c1)).status, 400)

    // Grants are live.
    await q.query(
      `update grant_rule set active=false where role=$1 AND operation='post_eligibilities'`,
      [adminRole],
    )
    assert.equal((await post({ service: s2, make: make1 })).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from eligibility where service=any($1)', [services])
    await run('delete from service where id=any($1)', [services])
    await run('delete from template where id=any($1)', [templates])
    await run('delete from policy where id=$1', [policy])
    await run('delete from lookup where parent=any($1)', [lookups])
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
