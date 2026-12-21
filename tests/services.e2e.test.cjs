require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('services: created off the shelf, activated only when ready', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'sv' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    adminRole = randomUUID(),
    deptRole = randomUUID(),
    made = [],
    keys = [],
    templates = [],
    policies = [],
    lookups = []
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
  const template = async (kind, state = 'published') => {
    const id = randomUUID()
    templates.push(id)
    await q.query(`insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}',$4)`, [
      id,
      kind,
      't' + id.slice(0, 8),
      state,
    ])
    return id
  }
  const policy = async (o = {}) => {
    const id = randomUUID()
    policies.push(id)
    const values = o.config
      ? { schema_version: 1, settings: {} }
      : {
          fixed_minor: 1,
          minimum_minor: 0,
          rate: 0,
          eligible_components: [],
          rounding_method: 'half_up',
        }
    await q.query(
      `insert into policy(id,family,scope,revision,"values",effective_at,state) values($1,$2,'s',1,$3::jsonb,$4,$5)`,
      [
        id,
        'f' + tag + id.slice(0, 6),
        JSON.stringify(values),
        o.effective === undefined ? new Date(Date.now() - 3600e3) : o.effective,
        o.state ?? 'approved',
      ],
    )
    return id
  }
  const lookup = async (family, active = true) => {
    const id = randomUUID()
    lookups.push(id)
    await q.query(
      `insert into lookup(id,family,code,label_en,label_ar,active) values($1,$2,$3,'x','x',$4)`,
      [id, family, 'c' + id.slice(0, 8), active],
    )
    return id
  }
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
    for (const op of [
      'get_services',
      'get_services_id',
      'post_services',
      'post_services_id_activate',
      'post_services_id_retire',
    ])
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
    const cat = await lookup('category'),
      deadCat = await lookup('category', false),
      make = await lookup('make')
    const W = await template('workflow'),
      I = await template('intake'),
      D = await template('diagnosis'),
      Q = await template('qc'),
      Idraft = await template('intake', 'draft'),
      Iretired = await template('intake', 'retired')
    const P = await policy(),
      Pdraft = await policy({ state: 'draft', effective: null }),
      Pfuture = await policy({ effective: new Date(Date.now() + 86400e3) }),
      Pretired = await policy({ state: 'retired' }),
      Pconfig = await policy({ config: true })
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/services'
    const call = (path, method, u, body, o = {}) => {
      if (o.key) keys.push(o.key)
      return fetch(url + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.key ? { 'idempotency-key': o.key } : {}),
          ...(o.match ? { 'if-match': o.match } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    let n = 0
    const mk = (o = {}) => ({
      code: `${tag}-${n++}`,
      revision: 1,
      category: cat,
      name_en: 'Towing',
      name_ar: 'سحب',
      description_en: 'Tow it',
      description_ar: 'سحبها',
      priority: 'emergency',
      methods: ['tow', 'roadside'],
      price_mode: 'range',
      low: 10000,
      high: 50000,
      minutes: 90,
      workflow: W,
      intake: I,
      diagnosis: D,
      qc: Q,
      pricing: P,
      ...o,
    })
    const post = (body, u = admin, key = randomUUID()) => call('', 'POST', u, body, { key })
    const act = (id, what, u, version, body, key = randomUUID()) =>
      call(`/${id}/${what}`, 'POST', u, body, {
        key,
        match: version === undefined ? undefined : `"${version}"`,
      })
    const refuse = async (r, status, code) => {
      const b = await r.json()
      assert.deepEqual([r.status, b.code], [status, code], JSON.stringify(b))
      return b
    }

    // Access.
    assert.equal((await call('', 'GET')).status, 401)
    for (const u of [narrow, nobody, cust]) {
      assert.equal((await call('', 'GET', u)).status, 403)
      assert.equal((await post(mk(), u)).status, 403)
      assert.equal((await call('/' + randomUUID(), 'GET', u)).status, 403)
      assert.equal((await act(randomUUID(), 'activate', u, 1, {})).status, 403)
      assert.equal((await act(randomUUID(), 'retire', u, 1, { reason: 'x' })).status, 403)
    }
    assert.equal((await post(mk(), null)).status, 401)

    // Validation.
    const bads = [
      null,
      {},
      mk({ extra: 1 }),
      mk({ code: ' ' }),
      mk({ revision: -1 }),
      mk({ category: 'x' }),
      mk({ name_en: '' }),
      mk({ description_ar: 4 }),
      mk({ priority: 'soon' }),
      mk({ methods: [] }),
      mk({ methods: ['tow', 'tow'] }),
      mk({ methods: ['teleport'] }),
      mk({ price_mode: 'free' }),
      mk({ price_mode: 'fixed', low: undefined, high: undefined }),
      mk({ price_mode: 'fixed', low: 5, high: 6 }),
      mk({ price_mode: 'range', high: undefined }),
      mk({ low: 9, high: 3 }),
      mk({ low: -1 }),
      mk({ low: 1.5 }),
      mk({ price_mode: 'review' }),
      mk({ minutes: -1 }),
      mk({ workflow: undefined }),
      mk({ pricing: 'x' }),
    ]
    for (const bad of bads)
      assert.equal((await post(bad)).status, 400, JSON.stringify(bad).slice(0, 120))
    assert.equal((await call('', 'POST', admin, mk())).status, 400, 'key required')
    for (const bad of ['?category=x', '?limit=0', '?cursor=zz', '?pricing=x'])
      assert.equal((await call(bad, 'GET', admin)).status, 400, bad)

    // References. Nothing is created when one fails.
    await refuse(await post(mk({ category: randomUUID() })), 422, 'INVALID_CATEGORY')
    await refuse(await post(mk({ category: deadCat })), 422, 'INVALID_CATEGORY')
    await refuse(await post(mk({ category: make })), 422, 'INVALID_CATEGORY')
    await refuse(await post(mk({ workflow: I })), 422, 'INVALID_WORKFLOW')
    await refuse(await post(mk({ intake: Iretired })), 422, 'INVALID_INTAKE')
    await refuse(await post(mk({ intake: randomUUID() })), 422, 'INVALID_INTAKE')
    await refuse(await post(mk({ diagnosis: Q })), 422, 'INVALID_DIAGNOSIS')
    await refuse(await post(mk({ qc: D })), 422, 'INVALID_QC')
    await refuse(await post(mk({ pricing: Pretired })), 422, 'INVALID_PRICING')
    await refuse(await post(mk({ pricing: Pconfig })), 422, 'INVALID_PRICING')
    await refuse(await post(mk({ pricing: randomUUID() })), 422, 'INVALID_PRICING')
    assert.equal(
      (await q.query('select count(*)::int c from service where code like $1', [tag + '%'])).rows[0].c,
      0,
    )

    // Create, replay, conflict, duplicate.
    const body = mk()
    const k = randomUUID()
    const r = await post(body, admin, k)
    assert.equal(r.status, 200)
    const rec = await r.json()
    assert.deepEqual([rec.version, rec.state], [1, 'inactive'])
    assert.deepEqual(await (await post(body, admin, k)).json(), rec, 'replay')
    assert.equal((await post(mk(), admin, k)).status, 409)
    await refuse(await post({ ...body, name_en: 'Other' }), 409, 'DUPLICATE_SERVICE')
    assert.equal((await post({ ...body, revision: 2 })).status, 200, 'a new revision of the same code')
    const row = await (await call('/' + rec.id, 'GET', admin)).json()
    assert.equal(row.active, false)
    assert.deepEqual(
      [row.low, row.high, row.minutes, row.methods],
      [10000, 50000, 90, ['tow', 'roadside']],
    )
    assert.equal((await call('/' + rec.id, 'GET', admin)).headers.get('etag'), '"1"')
    const lean = await (
      await post(
        mk({
          price_mode: 'review',
          low: undefined,
          high: undefined,
          minutes: undefined,
          diagnosis: undefined,
        }),
      )
    ).json()
    const leanRow = await (await call('/' + lean.id, 'GET', admin)).json()
    for (const f of ['low', 'high', 'minutes', 'diagnosis']) assert.equal(f in leanRow, false, f)
    assert.equal((await call('/' + randomUUID(), 'GET', admin)).status, 404)
    assert.equal((await call('/nope', 'GET', admin)).status, 400)

    // It is not on the public shelf until activated.
    const shelf = async () =>
      (await (await fetch(url.replace('/services', '/catalog') + '?limit=100')).json()).items.map(
        (x) => x.id,
      )
    assert.ok(!(await shelf()).includes(rec.id))

    // Activation.
    assert.equal((await act(rec.id, 'activate', admin, undefined, {})).status, 400, 'If-Match required')
    assert.equal((await act(rec.id, 'activate', admin, 1, { x: 1 })).status, 400, 'takes no body')
    assert.equal((await act(rec.id, 'activate', admin, 9, {})).status, 412)
    assert.equal((await act(randomUUID(), 'activate', admin, 1, {})).status, 404)
    const notReady = async (o, what) => {
      const s = await (await post(mk(o))).json()
      const b = await refuse(await act(s.id, 'activate', admin, 1, {}), 422, 'SERVICE_NOT_READY')
      assert.ok(b.message.includes(what), b.message)
      assert.equal(
        (await q.query('select active from service where id=$1', [s.id])).rows[0].active,
        false,
      )
      return s
    }
    await notReady({ intake: Idraft }, 'published intake')
    await notReady({ pricing: Pdraft }, 'effective pricing')
    await notReady({ pricing: Pfuture }, 'effective pricing')
    const slow = await notReady({ workflow: await template('workflow', 'draft') }, 'published workflow')
    await notReady(
      { qc: await template('qc', 'draft'), diagnosis: await template('diagnosis', 'draft') },
      'published qc',
    )
    // A category switched off after creation blocks activation too.
    const flip = await lookup('category')
    const late = await (await post(mk({ category: flip }))).json()
    await q.query('update lookup set active=false where id=$1', [flip])
    await refuse(await act(late.id, 'activate', admin, 1, {}), 422, 'SERVICE_NOT_READY')
    // The blocked attempt left its key free: fix the gap, then the same service activates.
    await q.query(
      `update template set state='published' where id=(select workflow from service where id=$1)`,
      [slow.id],
    )
    const ak = randomUUID()
    const ok = await act(slow.id, 'activate', admin, 1, {}, ak)
    assert.equal(ok.status, 200)
    const okRec = await ok.json()
    assert.deepEqual([okRec.version, okRec.state], [2, 'active'])
    assert.deepEqual(await (await act(slow.id, 'activate', admin, 1, {}, ak)).json(), okRec, 'replay')
    await refuse(await act(slow.id, 'activate', admin, 2, {}), 409, 'INVALID_STATE')
    const live = await (await act(rec.id, 'activate', admin, 1, undefined)).json()
    assert.equal(live.state, 'active')
    assert.ok((await shelf()).includes(rec.id), 'now on the public shelf')

    // Retire.
    assert.equal((await act(rec.id, 'retire', admin, 2)).status, 400, 'reason required')
    assert.equal((await act(rec.id, 'retire', admin, 2, { reason: ' ' })).status, 400)
    assert.equal((await act(rec.id, 'retire', admin, 1, { reason: 'obsolete' })).status, 412)
    const rt = await act(rec.id, 'retire', admin, 2, { reason: 'obsolete' })
    assert.equal(rt.status, 200)
    assert.deepEqual([(await rt.json()).state], ['inactive'])
    assert.ok(!(await shelf()).includes(rec.id), 'off the shelf again')
    await refuse(await act(rec.id, 'retire', admin, 3, { reason: 'again' }), 409, 'INVALID_STATE')
    const aud = (
      await q.query(`select reason from audit_event where action='service_retire' AND target=$1`, [
        rec.id,
      ])
    ).rows
    assert.deepEqual(
      aud.map((a) => a.reason),
      ['obsolete'],
    )
    // Retiring does not touch what was approved: the row keeps its templates and price.
    const kept = await (await call('/' + rec.id, 'GET', admin)).json()
    assert.deepEqual([kept.pricing, kept.low, kept.workflow], [P, 10000, W])

    // Racing activations: one wins.
    const racer = await (await post(mk())).json()
    const res = await Promise.all([
      act(racer.id, 'activate', admin, 1, {}),
      act(racer.id, 'activate', admin, 1, {}),
    ])
    assert.deepEqual(res.map((x) => x.status).sort(), [200, 412])

    // Listing and filters.
    const ids = async (qs) => (await (await call(qs, 'GET', admin)).json()).items.map((x) => x.id)
    const byCat = await ids('?category=' + cat + '&limit=100')
    assert.ok(byCat.includes(rec.id) && !byCat.includes(late.id))
    assert.deepEqual(await ids('?category=' + flip), [late.id])
    assert.ok((await ids('?pricing=' + Pfuture)).length === 1)
    assert.deepEqual(await ids('?intake=' + Idraft), (await ids('?intake=' + Idraft)).slice(0, 1))
    assert.equal((await ids('?qc=' + Q + '&limit=100')).includes(rec.id), true)
    const p1 = await (await call('?category=' + cat + '&limit=1', 'GET', admin)).json()
    assert.ok(p1.next_cursor)
    assert.equal(
      (await call('?cursor=' + encodeURIComponent(p1.next_cursor), 'GET', admin)).status,
      400,
      'bound to its filters',
    )
    const seen = []
    let cursor
    for (let i = 0; i < 20; i++) {
      const pg = await (
        await call(
          '?category=' + cat + '&limit=2' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
          'GET',
          admin,
        )
      ).json()
      seen.push(...pg.items.map((x) => x.id))
      cursor = pg.next_cursor
      if (!cursor) break
    }
    assert.deepEqual(new Set(seen), new Set(byCat))

    // Grants are live.
    await q.query(
      `update grant_rule set active=false where role=$1 AND operation='post_services_id_activate'`,
      [adminRole],
    )
    const fresh = await (await post(mk())).json()
    assert.equal((await act(fresh.id, 'activate', admin, 1, {})).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const ids = (
      await q.query(`select id from service where code like $1`, [tag + '%']).catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where target=any($1) OR actor=any($2)', [ids, made])
    await run('delete from service where id=any($1)', [ids])
    await run('delete from template where id=any($1)', [templates])
    await run('delete from policy where id=any($1)', [policies])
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
