require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('call center: staff log an emergency for a caller', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'cc' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    policy = randomUUID(),
    made = [],
    keys = [],
    roles = [],
    L = { lookups: [], templates: [], services: [], requests: [] }
  let app
  const phone = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
  const account = async (kind, grants = []) => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : 'st-' + p.slice(0, 8),
      kind === 'customer' ? phone() : null,
    ])
    if (kind === 'customer')
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
        [randomUUID(), p],
      )
    else {
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + p.slice(0, 8), dept],
      )
      if (grants.length) {
        const r = randomUUID()
        roles.push(r)
        await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
          r,
          'r' + r.slice(0, 12) + tag,
        ])
        for (const op of grants)
          await q.query(
            `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'department',true)`,
            [randomUUID(), r, op],
          )
        await q.query(
          `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
          [randomUUID(), staff, r],
        )
      }
    }
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token }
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
  const service = async (priority, active = true) => {
    const id = randomUUID(),
      [workflow, intake, qc] = L.templates
    L.services.push(id)
    await q.query(
      `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d',$4,'[]','review',$5,$6,$7,$8,$9)`,
      [id, 's' + id.slice(0, 8), L.lookups[0], priority, workflow, intake, qc, policy, active],
    )
    return id
  }
  const NAME = 'Caller ' + tag
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      dept,
      tag,
    ])
    const cs = await account('staff', ['post_call_center_emergencies']),
      nobody = await account('staff'),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/call-center/emergencies'
    const call = (u, body, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const refuse = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const category = await lookup('category'),
      make = await lookup('make'),
      model = await lookup('model', make),
      otherMake = await lookup('make')
    for (const kind of ['workflow', 'intake', 'qc']) {
      const id = randomUUID()
      L.templates.push(id)
      await q.query(
        `insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}','published')`,
        [id, kind, 't' + id.slice(0, 8)],
      )
    }
    await q.query(
      `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','draft')`,
      [policy, 'f' + tag],
    )
    const svc = await service('emergency'),
      svcEither = await service('either'),
      svcScheduled = await service('scheduled'),
      svcOff = await service('emergency', false)
    const triage = (o = {}) => ({
      starts: 'no',
      smoke: 'no',
      leak: 'unknown',
      hot: 'na',
      fuel_smell: 'no',
      road_hazard: 'no',
      preference: 'onsite',
      ...o,
    })
    const plateOf = () => 'C-' + randomBytes(3).toString('hex').toUpperCase()
    const body = (o = {}) => ({
      phone: phone(),
      name: NAME,
      vehicle: { make, model, model_year: 2019, plate: plateOf() },
      issue: 'Flat battery in a car park',
      address: '12 Nile Street',
      service_ids: [svc],
      triage: triage(),
      ...o,
    })
    const row = async (id) => (await q.query('select * from request where id=$1', [id])).rows[0]
    void category

    // Access and shape.
    assert.equal((await call(null, body())).status, 401)
    await refuse(await call(cust, body()), 403, 'ROLE_DENIED')
    await refuse(await call(nobody, body()), 403, 'ROLE_DENIED')
    assert.equal((await call(cs, body(), { nokey: true })).status, 400)
    for (const b of [
      undefined,
      null,
      {},
      { ...body(), extra: 1 },
      { ...body(), address: undefined },
      { ...body(), address: undefined, lat: 30.1 },
      { ...body(), phone: '0100' },
      { ...body(), service_ids: [] },
      { ...body(), service_ids: [svc, svc] },
      { ...body(), triage: triage({ smoke: 'maybe' }) },
      { ...body(), vehicle: { make, model, model_year: 1800, plate: 'X' } },
    ])
      assert.equal((await call(cs, b)).status, 400, JSON.stringify(b))
    await refuse(await call(cs, body({ service_ids: [svcScheduled] })), 422, 'INVALID_SERVICES')
    await refuse(await call(cs, body({ service_ids: [svcOff] })), 422, 'INVALID_SERVICES')
    await refuse(await call(cs, body({ service_ids: [randomUUID()] })), 422, 'INVALID_SERVICES')
    await refuse(
      await call(cs, body({ vehicle: { make: otherMake, model, model_year: 2019, plate: plateOf() } })),
      422,
      'INVALID_REFERENCE',
    )
    assert.equal(
      (await q.query(`select count(*)::int n from request where contact_name=$1`, [NAME])).rows[0].n,
      0,
      'refusals leave nothing behind',
    )

    // A logged emergency.
    const key = randomUUID(),
      b = body({
        service_ids: [svc, svcEither],
        lat: 30.0444196,
        lon: 31.2357116,
        triage: triage({ smoke: 'yes', preference: 'tow', notes: 'Smoke from the bonnet' }),
      })
    const ok = await call(cs, b, { key })
    assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
    const rec = await ok.json()
    L.requests.push(rec.id)
    assert.deepEqual([rec.version, rec.state], [1, 'submitted'])
    assert.equal(ok.headers.get('etag'), '"1"')
    assert.equal(ok.headers.get('cache-control'), 'no-store')
    const r = await row(rec.id)
    assert.deepEqual(
      [
        r.channel,
        r.priority,
        r.state,
        r.verification,
        r.hazard,
        r.method,
        r.owner,
        r.guest_phone,
        r.contact_name,
        r.verified_at,
      ],
      ['call_center', 'emergency', 'submitted', 'pending', true, 'tow', null, b.phone, NAME, null],
    )
    assert.match(r.ref, /^EM-[0-9A-F]{12}$/)
    assert.equal(Number(r.lat), 30.04442)
    assert.equal(
      (await q.query('select count(*)::int n from request_item where request=$1', [rec.id])).rows[0].n,
      2,
    )
    const t = (await q.query('select * from triage where request=$1', [rec.id])).rows[0]
    assert.deepEqual(
      [t.smoke, t.preference, t.verification, t.notes],
      ['yes', 'tow', 'required', 'Smoke from the bonnet'],
    )
    assert.equal(
      (await q.query('select count(*)::int n from challenge where target=$1', [rec.id])).rows[0].n,
      0,
      'no code is sent',
    )
    const audit = (await q.query(`select * from audit_event where target=$1`, [rec.id])).rows
    assert.deepEqual(
      [audit.length, audit[0].action, audit[0].actor],
      [1, 'call_center_emergency_create', cs.p],
    )
    assert.ok(!JSON.stringify(audit[0]).includes(b.phone) && !JSON.stringify(audit[0]).includes(NAME))
    // A replay answers from the first receipt, a changed body under the same key is a conflict.
    assert.deepEqual(await (await call(cs, b, { key })).json(), rec)
    await refuse(await call(cs, body(), { key }), 409, 'IDEMPOTENCY_CONFLICT')
    assert.equal(
      (await q.query(`select count(*)::int n from request where contact_name=$1`, [NAME])).rows[0].n,
      1,
    )
    // A known plate reuses its vehicle. No hazard means no technical callback is required.
    const again = await call(
      cs,
      body({ vehicle: { ...b.vehicle, plate: b.vehicle.plate.toLowerCase() } }),
    )
    assert.equal(again.status, 200)
    const rec2 = await again.json()
    L.requests.push(rec2.id)
    assert.equal((await row(rec2.id)).vehicle, r.vehicle)
    assert.equal(
      (await q.query('select verification from triage where request=$1', [rec2.id])).rows[0]
        .verification,
      'unassessed',
    )
    assert.equal((await row(rec2.id)).hazard, false)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const reqs = (
      await q
        .query(`select id,vehicle from request where contact_name=$1`, [NAME])
        .catch(() => ({ rows: [] }))
    ).rows
    const all = [...new Set([...L.requests, ...reqs.map((r) => r.id)])]
    await run('delete from audit_event where target=any($1)', [all])
    await run('delete from triage where request=any($1)', [all])
    await run('delete from request_item where request=any($1)', [all])
    await run('delete from request where id=any($1)', [all])
    await run('delete from vehicle where id=any($1)', [reqs.map((r) => r.vehicle)])
    await run('delete from service where id=any($1)', [L.services])
    await run('delete from template where id=any($1)', [L.templates])
    await run('delete from policy where id=$1', [policy])
    await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
