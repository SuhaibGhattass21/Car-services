require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('addresses: a customer keeps their own saved places', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'ad' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    made = [],
    keys = [],
    roles = []
  let app
  const account = async (name, kind = 'customer') => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID(),
      customer = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : `${name}-${tag}`,
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
    ])
    if (kind === 'customer')
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
        [customer, p],
      )
    else {
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, base],
      )
      // Even a Super Admin grant gives staff no way into a customer's saved places.
      const r = randomUUID()
      roles.push(r)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        r,
        `${name}-${tag}`,
      ])
      for (const op of [
        'get_addresses',
        'post_addresses',
        'get_addresses_id',
        'post_addresses_id_archive',
      ])
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'organization',true)`,
          [randomUUID(), r, op],
        )
      await q.query(
        `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
        [randomUUID(), staff, r],
      )
    }
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, customer }
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      base,
      tag + 'a',
    ])
    const a = await account('a'),
      b = await account('b'),
      sa = await account('sa', 'staff')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1/addresses'
    const call = (path, method, u, body, o = {}) => {
      if (o.key) keys.push(o.key)
      return fetch(root + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.key ? { 'idempotency-key': o.key } : {}),
          ...(o.match !== undefined ? { 'if-match': `"${o.match}"` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const refuse = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const body = (u, o = {}) => ({
      customer: u.customer,
      label: 'Home',
      detail: '12 Nile St, Giza',
      preferred: false,
      ...o,
    })
    const add = (u, b, key = randomUUID()) => call('', 'POST', u, b, { key })
    const ids = async (u, qs = '') =>
      (await (await call('?limit=100' + qs, 'GET', u)).json()).items.map((x) => x.id)

    // Access: customers only, whatever a staff grant says.
    assert.equal((await call('', 'GET')).status, 401)
    assert.equal((await add(null, body(a))).status, 401)
    assert.equal((await call('', 'GET', sa)).status, 403)
    assert.equal((await add(sa, body(a))).status, 403)
    assert.equal((await call('/' + randomUUID(), 'GET', sa)).status, 403)
    assert.equal(
      (await call(`/${randomUUID()}/archive`, 'POST', sa, undefined, { key: randomUUID(), match: 1 }))
        .status,
      403,
    )

    // Validation.
    for (const bad of [
      null,
      {},
      { ...body(a), extra: 1 },
      { ...body(a), preferred: undefined },
      { ...body(a), preferred: 'yes' },
      body(a, { label: ' ' }),
      body(a, { label: 'x'.repeat(101) }),
      body(a, { detail: '' }),
      body(a, { detail: 'x'.repeat(501) }),
      body(a, { customer: 'x' }),
      body(a, { phone: '0100' }),
      body(a, { lat: 30 }),
      body(a, { lon: 31 }),
      body(a, { lat: 91, lon: 31 }),
      body(a, { lat: 30, lon: 181 }),
      body(a, { lat: '30', lon: 31 }),
      body(a, { contact: ' ' }),
    ])
      assert.equal((await add(a, bad)).status, 400, JSON.stringify(bad))
    assert.equal((await call('', 'POST', a, body(a))).status, 400, 'key required')
    for (const bad of ['?customer=x', '?limit=0', '?cursor=zz', '?label=a'])
      assert.equal((await call(bad, 'GET', a)).status, 400, bad)
    assert.equal((await call('/x', 'GET', a)).status, 400)
    await refuse(await add(a, body(b)), 404, 'NOT_FOUND')
    await refuse(await add(a, body(a, { customer: randomUUID() })), 404, 'NOT_FOUND')

    // Create, replay, conflict.
    const k = randomUUID()
    const full = body(a, {
      label: 'Work',
      contact: 'Reception',
      phone: '+201000000007',
      lat: 30.0444196,
      lon: 31.2357116,
    })
    const r1 = await add(a, full, k)
    assert.equal(r1.status, 200)
    const home = await r1.json()
    assert.deepEqual([home.version, home.state], [1, 'created'])
    assert.deepEqual(await (await add(a, full, k)).json(), home, 'replay')
    assert.equal((await add(a, body(a, { label: 'Other' }), k)).status, 409, 'same key other content')
    assert.equal(
      (await q.query('select count(*)::int c from address where customer=$1', [a.customer])).rows[0].c,
      1,
    )
    const one = await call('/' + home.id, 'GET', a)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    assert.equal(one.headers.get('cache-control'), 'no-store')
    const { created_at, updated_at, ...fields } = await one.json()
    assert.match(created_at, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/)
    assert.match(updated_at, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/)
    assert.deepEqual(fields, {
      id: home.id,
      version: 1,
      customer: a.customer,
      label: 'Work',
      detail: '12 Nile St, Giza',
      contact: 'Reception',
      phone: '+201000000007',
      lat: 30.04442,
      lon: 31.235712,
      preferred: false,
    })
    const bare = await (
      await call('/' + (await (await add(a, body(a, { label: 'Bare' }))).json()).id, 'GET', a)
    ).json()
    assert.deepEqual(
      ['contact' in bare, 'phone' in bare, 'lat' in bare, 'lon' in bare],
      [false, false, false, false],
      'empty fields are left out',
    )

    // One preferred place: the newest takes over.
    const p1 = await (await add(a, body(a, { label: 'P1', preferred: true }))).json()
    assert.equal((await (await call('/' + p1.id, 'GET', a)).json()).preferred, true)
    const p2 = await (await add(a, body(a, { label: 'P2', preferred: true }))).json()
    const flags = (
      await q.query('select id,preferred,version from address where customer=$1 AND preferred', [
        a.customer,
      ])
    ).rows
    assert.deepEqual(
      flags.map((x) => x.id),
      [p2.id],
    )
    assert.equal(
      (await q.query('select version from address where id=$1', [p1.id])).rows[0].version,
      2,
      'the one that lost it moved on',
    )

    // Reads: your own only.
    const bAddr = await (await add(b, body(b, { label: 'B home' }))).json()
    assert.ok((await ids(a)).includes(home.id) && !(await ids(a)).includes(bAddr.id))
    assert.deepEqual(await ids(b), [bAddr.id])
    assert.deepEqual(await ids(a, '&customer=' + b.customer), [], 'a stranger customer id finds nothing')
    assert.ok((await ids(a, '&customer=' + a.customer)).includes(home.id))
    assert.equal((await call('/' + bAddr.id, 'GET', a)).status, 404)
    assert.equal((await call('/' + randomUUID(), 'GET', a)).status, 404)
    const page = await (await call('?limit=1', 'GET', a)).json()
    assert.ok(page.next_cursor)
    assert.equal(
      (
        await call(
          '?limit=1&customer=' + a.customer + '&cursor=' + encodeURIComponent(page.next_cursor),
          'GET',
          a,
        )
      ).status,
      400,
    )
    const seen = []
    let cur
    for (let n = 0; n < 10; n++) {
      const pg = await (
        await call('?limit=2' + (cur ? '&cursor=' + encodeURIComponent(cur) : ''), 'GET', a)
      ).json()
      seen.push(...pg.items.map((x) => x.id))
      cur = pg.next_cursor
      if (!cur) break
    }
    assert.deepEqual(seen.sort(), (await ids(a)).sort(), 'paging reaches every row once')

    // Archive: needs the key and the version, takes no body, and only the owner can do it.
    const arch = (id, u, version, key = randomUUID(), body) =>
      call(`/${id}/archive`, 'POST', u, body, { key, match: version })
    assert.equal(
      (await call(`/${p1.id}/archive`, 'POST', a, undefined, { match: 2 })).status,
      400,
      'key required',
    )
    assert.equal(
      (await call(`/${p1.id}/archive`, 'POST', a, undefined, { key: randomUUID() })).status,
      400,
      'If-Match required',
    )
    assert.equal((await arch(p1.id, a, 2, randomUUID(), { x: 1 })).status, 400)
    assert.equal((await arch('x', a, 2)).status, 400)
    assert.equal((await arch(p1.id, b, 2)).status, 404, 'not theirs')
    assert.equal((await arch(randomUUID(), a, 1)).status, 404)
    assert.equal((await arch(p1.id, a, 9)).status, 412)
    assert.ok((await ids(a)).includes(p1.id), 'refusals remove nothing')
    const ak = randomUUID()
    const ar = await arch(p1.id, a, 2, ak)
    assert.equal(ar.status, 200)
    const arc = await ar.json()
    assert.deepEqual([arc.id, arc.version, arc.state], [p1.id, 3, 'archived'])
    assert.deepEqual(await (await arch(p1.id, a, 2, ak)).json(), arc, 'replay')
    assert.ok(!(await ids(a)).includes(p1.id))
    assert.equal((await call('/' + p1.id, 'GET', a)).status, 404)
    assert.equal((await arch(p1.id, a, 2)).status, 404, 'already gone')
    assert.equal(
      (await q.query('select archived_at is not null a, preferred p from address where id=$1', [p1.id]))
        .rows[0].a,
      true,
      'kept, not deleted',
    )
    assert.equal(
      (await q.query('select preferred from address where id=$1', [p1.id])).rows[0].preferred,
      false,
    )
    const au = (
      await q.query(`select before_data from audit_event where action='address_archive' AND target=$1`, [
        p1.id,
      ])
    ).rows
    assert.deepEqual(
      au.map((x) => x.before_data),
      [{ label: 'P1', preferred: false }],
    )

    // The limit.
    for (let n = 0; n < 40; n++) {
      const r = await add(b, body(b, { label: 'L' + n }))
      if (r.status !== 200) {
        await refuse(r, 422, 'ADDRESS_LIMIT')
        break
      }
    }
    assert.equal(
      (await q.query('select count(*)::int c from address where customer=$1', [b.customer])).rows[0].c,
      20,
    )
    assert.equal((await arch((await ids(b))[0], b, 1)).status, 200)
    assert.equal(
      (await add(b, body(b, { label: 'again' }))).status,
      200,
      'room again after removing one',
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const cust = (
      await q.query('select id from customer where actor=any($1)', [made]).catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    const addr = (
      await q.query('select id from address where customer=any($1)', [cust]).catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from address where customer=any($1)', [cust])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from department where id=$1', [base])
    void addr
    await q.end().catch(() => {})
  }
})
