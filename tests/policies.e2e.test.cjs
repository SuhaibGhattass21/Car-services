require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('policies: draft, approve and retire with evidence', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'pl' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    roles = { sa: randomUUID(), fin: randomUUID(), dept: randomUUID() },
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
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      base,
      tag + 'b',
    ])
    for (const [k, id] of Object.entries(roles))
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [id, `${k}-${tag}`])
    const ops = [
      'get_policies',
      'get_policies_id',
      'post_policies',
      'post_policies_id_approve',
      'post_policies_id_retire',
    ]
    const grant = (role, op, scope) =>
      q.query(`insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`, [
        randomUUID(),
        role,
        op,
        scope,
      ])
    for (const op of ops) await grant(roles.sa, op, 'organization')
    for (const op of ops.slice(0, 4)) await grant(roles.fin, op, 'organization')
    for (const op of ops) await grant(roles.dept, op, 'department')
    const sa = await account('sa'),
      fin = await account('fin'),
      narrow = await account('narrow'),
      nobody = await account('nobody'),
      cust = await account('c', 'customer')
    await give(sa, roles.sa)
    await give(fin, roles.fin)
    await give(narrow, roles.dept)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/policies'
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
    const price = (o = {}) => ({
      fixed_minor: 5000,
      minimum_minor: 2000,
      rate: 0.15,
      eligible_components: ['parts', 'labor'],
      rounding_method: 'half_up',
      ...o,
    })
    let rev = 0
    const mk = (o = {}) => ({
      family: 'fee-' + tag,
      scope: 'org',
      revision: ++rev,
      values: price(),
      ...o,
    })
    const post = (body, u = sa, key = randomUUID()) => call('', 'POST', u, body, { key })
    const decide = (id, what, u, version, reason = 'reviewed', key = randomUUID()) =>
      call(`/${id}/${what}`, 'POST', u, reason === null ? undefined : { reason }, {
        key,
        match: version === undefined ? undefined : `"${version}"`,
      })

    // Access.
    assert.equal((await call('', 'GET')).status, 401)
    for (const u of [narrow, nobody, cust]) {
      assert.equal((await call('', 'GET', u)).status, 403)
      assert.equal((await post(mk(), u)).status, 403)
      assert.equal((await call('/' + randomUUID(), 'GET', u)).status, 403)
      assert.equal((await decide(randomUUID(), 'approve', u, 1)).status, 403)
      assert.equal((await decide(randomUUID(), 'retire', u, 1)).status, 403)
    }
    assert.equal((await post(mk(), null)).status, 401)
    assert.equal((await decide(randomUUID(), 'retire', fin, 1)).status, 403, 'finance cannot retire')

    // Validation.
    for (const bad of [
      null,
      {},
      mk({ extra: 1 }),
      mk({ family: ' ' }),
      mk({ scope: '' }),
      mk({ revision: -1 }),
      mk({ revision: 1.5 }),
      mk({ values: null }),
      mk({ values: {} }),
      mk({ values: price({ extra: 1 }) }),
      mk({ values: price({ fixed_minor: -1 }) }),
      mk({ values: price({ fixed_minor: 1.5 }) }),
      mk({ values: price({ rate: -0.1 }) }),
      mk({ values: price({ rate: 0.123456789 }) }),
      mk({ values: price({ eligible_components: ['a', 'a'] }) }),
      mk({ values: price({ eligible_components: [''] }) }),
      mk({ values: price({ rounding_method: '' }) }),
      mk({ values: { schema_version: 1 } }),
      mk({ values: { schema_version: -1, settings: {} } }),
      mk({ values: { schema_version: 1, settings: [] } }),
      mk({ values: { schema_version: 1, settings: {}, extra: 1 } }),
      mk({ effective_at: 'tomorrow' }),
    ])
      assert.equal((await post(bad)).status, 400, JSON.stringify(bad).slice(0, 100))
    assert.equal((await call('', 'POST', sa, mk())).status, 400, 'key required')
    for (const bad of ['?state=live', '?approved_by=x', '?limit=0'])
      assert.equal((await call(bad, 'GET', sa)).status, 400, bad)

    // Create.
    const body = mk({ effective_at: '2030-01-01T00:00:00Z' })
    const k = randomUUID()
    const r = await post(body, sa, k)
    assert.equal(r.status, 200)
    const rec = await r.json()
    assert.deepEqual([rec.version, rec.state], [1, 'draft'])
    assert.deepEqual(await (await post(body, sa, k)).json(), rec, 'replay')
    assert.equal((await post(mk(), sa, k)).status, 409)
    const dup = await post({ ...body, values: price({ fixed_minor: 1 }) })
    assert.deepEqual([dup.status, (await dup.json()).code], [409, 'DUPLICATE_POLICY'])
    assert.equal((await post({ ...body, scope: 'other' })).status, 200, 'same revision in another scope')
    const cfg = await (
      await post(mk({ values: { schema_version: 1, settings: { a: { b: [1] } } } }), fin)
    ).json()
    const got = await call('/' + rec.id, 'GET', fin)
    assert.equal(got.status, 200)
    assert.equal(got.headers.get('etag'), '"1"')
    const row = await got.json()
    assert.deepEqual(row.values, price())
    assert.equal(row.effective_at, '2030-01-01T00:00:00.000000Z')
    assert.equal('approved_by' in row, false)
    assert.equal((await call('/' + randomUUID(), 'GET', sa)).status, 404)
    assert.equal((await call('/nope', 'GET', sa)).status, 400)

    // Approve.
    assert.equal((await decide(rec.id, 'approve', fin)).status, 400, 'If-Match required')
    assert.equal((await decide(rec.id, 'approve', fin, 1, null)).status, 400, 'reason required')
    assert.equal((await decide(rec.id, 'approve', fin, 1, '  ')).status, 400)
    assert.equal((await decide(rec.id, 'approve', fin, 9)).status, 412)
    assert.equal((await decide(randomUUID(), 'approve', fin, 1)).status, 404)
    const cr = await decide(cfg.id, 'approve', sa, 1)
    assert.deepEqual([cr.status, (await cr.json()).code], [422, 'NO_FAMILY_DEFINITION'])
    assert.equal(
      (await q.query('select state from policy where id=$1', [cfg.id])).rows[0].state,
      'draft',
    )
    const ak = randomUUID()
    const ap = await decide(rec.id, 'approve', fin, 1, 'Reviewed by finance', ak)
    assert.equal(ap.status, 200)
    const apr = await ap.json()
    assert.deepEqual([apr.version, apr.state], [2, 'approved'])
    assert.deepEqual(
      await (await decide(rec.id, 'approve', fin, 1, 'Reviewed by finance', ak)).json(),
      apr,
      'replay',
    )
    const after = await (await call('/' + rec.id, 'GET', sa)).json()
    assert.equal(after.approved_by, fin.staff)
    assert.equal(after.state, 'approved')
    assert.equal(after.effective_at, '2030-01-01T00:00:00.000000Z', 'a set effective time is kept')
    const again = await decide(rec.id, 'approve', fin, 2)
    assert.deepEqual([again.status, (await again.json()).code], [409, 'INVALID_STATE'])
    const aud = (
      await q.query(
        `select reason,before_data,after_data from audit_event where action='policy_approve' AND target=$1`,
        [rec.id],
      )
    ).rows
    assert.equal(aud.length, 1)
    assert.equal(aud[0].reason, 'Reviewed by finance')
    // Without an effective time, approval sets one.
    const open = await (await post(mk())).json()
    await decide(open.id, 'approve', sa, 1)
    assert.ok((await (await call('/' + open.id, 'GET', sa)).json()).effective_at)

    // Retire. A policy that is approved or still draft can go. A retired one cannot.
    assert.equal((await decide(rec.id, 'retire', sa, 1)).status, 412)
    const rt = await decide(rec.id, 'retire', sa, 2, 'superseded')
    assert.equal(rt.status, 200)
    assert.deepEqual([(await rt.json()).state], ['retired'])
    assert.equal((await decide(rec.id, 'retire', sa, 3)).status, 409)
    assert.equal((await decide(rec.id, 'approve', sa, 3)).status, 409)
    assert.equal((await decide(cfg.id, 'retire', sa, 1)).status, 200, 'abandoning a draft')

    // Racing approvals: one wins.
    const racer = await (await post(mk())).json()
    const res = await Promise.all([
      decide(racer.id, 'approve', sa, 1),
      decide(racer.id, 'approve', fin, 1),
    ])
    assert.deepEqual(res.map((x) => x.status).sort(), [200, 412])

    // Listing.
    const by = async (qs) => (await (await call(qs, 'GET', sa)).json()).items.map((x) => x.id)
    const approved = await by('?state=approved&limit=100')
    assert.ok(approved.includes(open.id) && !approved.includes(rec.id))
    assert.ok((await by('?state=retired&limit=100')).includes(rec.id))
    assert.ok(
      (await by('?approved_by=' + fin.staff + '&limit=100')).includes(racer.id) ||
        (await by('?approved_by=' + sa.staff + '&limit=100')).includes(racer.id),
    )
    const first = await (await call('?state=approved&limit=1', 'GET', sa)).json()
    assert.ok(first.next_cursor)
    assert.equal(
      (await call('?state=retired&cursor=' + encodeURIComponent(first.next_cursor), 'GET', sa)).status,
      400,
    )

    // Grants are live.
    await q.query(
      `update grant_rule set active=false where role=$1 AND operation='post_policies_id_approve'`,
      [roles.fin],
    )
    const late = await (await post(mk())).json()
    assert.equal((await decide(late.id, 'approve', fin, 1)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const ids = (
      await q.query(`select id from policy where family=$1`, ['fee-' + tag]).catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where target=any($1) OR actor=any($2)', [ids, made])
    await run('delete from policy where id=any($1)', [ids])
    await run('delete from staff_role where role=any($1)', [Object.values(roles)])
    await run('delete from grant_rule where role=any($1)', [Object.values(roles)])
    await run('delete from role where id=any($1)', [Object.values(roles)])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=$1', [base])
    await q.end().catch(() => {})
  }
})
