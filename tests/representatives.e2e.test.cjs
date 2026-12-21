require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('representatives: owners prepare and revoke authorizations', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'rp' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    keys = [],
    L = { lookups: [], vehicles: [], owns: [], requests: [], reps: [], intents: [] }
  let app
  const phone = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
  const account = async (kind = 'customer') => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      customer = randomUUID(),
      ph = phone()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : 'st-' + tag,
      kind === 'customer' ? ph : null,
    ])
    if (kind === 'customer')
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
        [customer, p],
      )
    else {
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [dept, tag],
      )
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [randomUUID(), p, 'E' + tag, dept],
      )
    }
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, customer, phone: ph }
  }
  const lookup = async (family, parent = null) => {
    const id = randomUUID()
    L.lookups.push(id)
    await q.query(
      `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,'x','x',true)`,
      [id, family, 'c' + id.slice(0, 8), parent],
    )
    return id
  }
  try {
    await q.connect()
    const a = await account(),
      b = await account(),
      d = await account(),
      staff = await account('staff')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1/representatives'
    const call = (path, u, body, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(root + path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
          ...(o.match !== undefined ? { 'if-match': `"${o.match}"` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const refuse = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const make = await lookup('make'),
      model = await lookup('model', make)
    const own = async (c, n, ends = null) => {
      const id = randomUUID()
      L.vehicles.push(id)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4||$5)`,
        [id, make, model, n, tag],
      )
      const ow = randomUUID()
      L.owns.push(ow)
      await q.query(
        `insert into ownership(id,customer,vehicle,starts,declaration,ends) values($1,$2,$3,now()-interval '2 day',now(),$4)`,
        [ow, c.customer, id, ends],
      )
      return id
    }
    const v1 = await own(a, 1),
      vb = await own(b, 2),
      vOld = await own(a, 3, new Date(Date.now() - 3600_000))
    const body = (o = {}) => ({
      vehicle: v1,
      name: 'Sam',
      phone: phone(),
      pickup: true,
      collection: false,
      ...o,
    })
    const prep = (u, b2, o) => call('/prepare', u, b2, o)
    const intent = (id) =>
      q.query('select * from delegation_intent where id=$1', [id]).then((r) => r.rows[0])

    // Access.
    assert.equal((await prep(null, body())).status, 401)
    assert.equal((await prep(staff, body())).status, 403)
    assert.equal((await call(`/${randomUUID()}/revoke`, staff, undefined, { match: 1 })).status, 403)
    assert.equal((await call(`/${randomUUID()}/revoke`, null, undefined, { match: 1 })).status, 401)

    // Preparing.
    assert.equal((await prep(a, body(), { nokey: true })).status, 400)
    for (const x of [
      undefined,
      null,
      {},
      { ...body(), extra: 1 },
      { ...body(), vehicle: 'x' },
      { ...body(), name: ' ' },
      { ...body(), name: 'x'.repeat(101) },
      { ...body(), phone: '0100' },
      { ...body(), pickup: 'yes' },
      { vehicle: v1, name: 'Sam', phone: phone(), pickup: true },
    ])
      assert.equal((await prep(a, x)).status, 400, JSON.stringify(x))
    // Only a current owner may name a representative for the vehicle.
    for (const v of [vb, vOld, randomUUID()])
      await refuse(await prep(a, body({ vehicle: v })), 404, 'NOT_FOUND')
    await refuse(await prep(a, body({ phone: a.phone })), 422, 'OWN_PHONE')
    assert.equal(
      (await q.query('select count(*)::int n from delegation_intent where owner=$1', [a.customer]))
        .rows[0].n,
      0,
    )

    const key = randomUUID(),
      b1 = body({ phone: d.phone, name: ' Dana ' })
    const r1 = await prep(a, b1, { key })
    assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
    const out = await r1.json()
    assert.deepEqual(Object.keys(out), ['authorization'])
    const row = await intent(out.authorization)
    assert.deepEqual(
      [
        row.owner,
        row.vehicle,
        row.name,
        row.phone,
        row.pickup,
        row.collection,
        row.request,
        row.revoked,
      ],
      [a.customer, v1, 'Dana', d.phone, true, false, null, null],
    )
    assert.deepEqual(
      await (await prep(a, b1, { key })).json(),
      out,
      'a replay returns the same authorization',
    )
    await refuse(await prep(a, { ...b1, name: 'Other' }, { key }), 409, 'IDEMPOTENCY_CONFLICT')
    // The same person cannot hold two open authorizations for one vehicle. The refusal spends no key.
    const dk = randomUUID()
    await refuse(await prep(a, { ...b1, pickup: false }, { key: dk }), 409, 'AUTHORIZATION_EXISTS')
    assert.equal(
      (await q.query('select count(*)::int n from delegation_intent where owner=$1', [a.customer]))
        .rows[0].n,
      1,
    )

    // Revoking an unused authorization.
    await refuse(
      await call(`/${out.authorization}/revoke`, b, undefined, { match: 1 }),
      404,
      'NOT_FOUND',
    )
    assert.equal(
      (await call(`/${out.authorization}/revoke`, a, { x: 1 }, { match: 1 })).status,
      400,
      'no body',
    )
    assert.equal(
      (await call(`/${out.authorization}/revoke`, a, undefined, {})).status,
      400,
      'If-Match is required',
    )
    assert.equal(
      (await call(`/${out.authorization}/revoke`, a, undefined, { match: 1, nokey: true })).status,
      400,
    )
    assert.equal((await call('/nope/revoke', a, undefined, { match: 1 })).status, 400)
    await refuse(await call(`/${randomUUID()}/revoke`, a, undefined, { match: 1 }), 404, 'NOT_FOUND')
    const rk = randomUUID()
    await refuse(
      await call(`/${out.authorization}/revoke`, a, undefined, { match: 9, key: rk }),
      412,
      'STALE_VERSION',
    )
    const rv = await call(`/${out.authorization}/revoke`, a, undefined, { match: 1, key: rk })
    assert.equal(rv.status, 200, JSON.stringify(await rv.clone().json()))
    const rec = await rv.json()
    assert.deepEqual([rec.id, rec.version, rec.state], [out.authorization, 2, 'revoked'])
    assert.equal(rv.headers.get('etag'), '"2"')
    assert.ok((await intent(out.authorization)).revoked)
    assert.deepEqual(
      await (await call(`/${out.authorization}/revoke`, a, undefined, { match: 1, key: rk })).json(),
      rec,
    )
    await refuse(
      await call(`/${out.authorization}/revoke`, a, undefined, { match: 2 }),
      409,
      'ALREADY_REVOKED',
    )
    // A revoked authorization frees the slot for the same person.
    assert.equal((await prep(a, b1)).status, 200)

    // The limit counts open authorizations only.
    let last
    for (let n = 0; n < 12; n++) {
      last = await prep(a, body())
      if (last.status !== 200) break
    }
    await refuse(last, 422, 'AUTHORIZATION_LIMIT')
    assert.equal(
      (
        await q.query(
          'select count(*)::int n from delegation_intent where owner=$1 AND vehicle=$2 AND revoked IS NULL',
          [a.customer, v1],
        )
      ).rows[0].n,
      10,
    )

    // Revoking a representative that exists on a request, and a used authorization along with its representative.
    const request = async () => {
      const id = randomUUID()
      L.requests.push(id)
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','undecided','confirmed')`,
        [id, 'R' + id.slice(0, 12), a.customer, v1],
      )
      return id
    }
    const rep = async (req) => {
      const id = randomUUID()
      L.reps.push(id)
      await q.query(
        `insert into representative(id,owner,request,name,phone,delegate,can_request,pickup,collection,authorized_at)
 values($1,$2,$3,'R','+201000000004',$4,true,true,false,now())`,
        [id, a.customer, req, d.p],
      )
      return id
    }
    const live = async (id) =>
      (await q.query('select revoked_at,version from representative where id=$1', [id])).rows[0]
    const repId = await rep(await request())
    const rr = await call(`/${repId}/revoke`, a, undefined, { match: 1 })
    assert.equal(rr.status, 200, JSON.stringify(await rr.clone().json()))
    assert.deepEqual([(await rr.json()).version, (await live(repId)).version], [2, 2])
    assert.ok((await live(repId)).revoked_at)
    await refuse(await call(`/${repId}/revoke`, a, undefined, { match: 2 }), 409, 'ALREADY_REVOKED')

    const req2 = await request(),
      rep2 = await rep(req2),
      used = randomUUID()
    L.intents.push(used)
    await q.query(
      `insert into delegation_intent(id,owner,vehicle,name,phone,pickup,collection,request) values($1,$2,$3,'D',$4,true,false,$5)`,
      [used, a.customer, v1, phone(), req2],
    )
    assert.equal((await call(`/${used}/revoke`, a, undefined, { match: 1 })).status, 200)
    assert.ok((await live(rep2)).revoked_at, 'a used authorization takes its representative with it')
    // The delegate's own view drops it at once.
    const mine = await fetch((await app.getUrl()) + '/api/v1/me/representations', {
      headers: { authorization: 'Bearer ' + d.token },
    })
    assert.deepEqual((await mine.json()).items, [])
    const au = (
      await q.query(
        `select count(*)::int n from audit_event where action='representative_revoke' AND actor=$1`,
        [a.p],
      )
    ).rows[0].n
    assert.equal(au, 3)
    assert.ok(
      !(
        await q.query(
          `select after_data from audit_event where action='representative_prepare' AND actor=$1`,
          [a.p],
        )
      ).rows.some((r) => JSON.stringify(r.after_data).includes(d.phone)),
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const cust = (
      await q.query('select id from customer where actor=any($1)', [made]).catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from representative where id=any($1)', [L.reps])
    await run('delete from delegation_intent where owner=any($1)', [cust])
    await run('delete from request where id=any($1)', [L.requests])
    await run('delete from ownership where id=any($1)', [L.owns])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
