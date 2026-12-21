require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('references: merging a duplicate controlled value', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'rf' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    roles = [],
    keys = [],
    L = { lookups: [], vehicles: [], services: [], templates: [], expenses: [], elig: [] },
    policy = randomUUID()
  let app
  const account = async (name, ops) => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,state) values($1,'staff',$2,'active')`, [
      p,
      `${name}-${tag}`,
    ])
    await q.query(
      `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
      [staff, p, 'E' + name + tag, dept],
    )
    const r = randomUUID()
    roles.push(r)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [r, `${name}-${tag}`])
    for (const op of ops)
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'organization',true)`,
        [randomUUID(), r, op],
      )
    await q.query(
      `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
      [randomUUID(), staff, r],
    )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, staff }
  }
  const lookup = async (family, o = {}) => {
    const id = randomUUID()
    L.lookups.push(id)
    await q.query(
      `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,'x','x',$5)`,
      [id, family, 'c' + id.slice(0, 8), o.parent ?? null, o.active ?? true],
    )
    return id
  }
  const row = async (id) =>
    (await q.query('select version,active,parent from lookup where id=$1', [id])).rows[0]
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      dept,
      tag,
    ])
    const sa = await account('sa', ['post_references_id_merge']),
      other = await account('ot', ['get_vehicles'])
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const base = (await app.getUrl()) + '/api/v1/references/'
    const merge = async (u, id, body, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(base + id + '/merge', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
          ...(o.match === null ? {} : { 'if-match': `"${o.match ?? (await row(id))?.version ?? 1}"` }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const refuse = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }

    // Data: a duplicate make with a model, a vehicle and an eligibility, and a duplicate category with a service and an expense.
    const dup = await lookup('make'),
      keep = await lookup('make'),
      model = await lookup('model', { parent: dup }),
      color = await lookup('color'),
      catDup = await lookup('category'),
      catKeep = await lookup('category')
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
    const [workflow, intake, qc] = L.templates
    const service = randomUUID()
    L.services.push(service)
    await q.query(
      `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,true)`,
      [service, 's' + service.slice(0, 8), catDup, workflow, intake, qc, policy],
    )
    const vehicle = randomUUID()
    L.vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate,color) values($1,$2,$3,2020,'P','NP'||$4,$5)`,
      [vehicle, dup, model, tag, color],
    )
    const elig = randomUUID()
    L.elig.push(elig)
    await q.query(`insert into eligibility(id,service,make) values($1,$2,$3)`, [elig, service, dup])
    const expense = randomUUID()
    L.expenses.push(expense)
    await q.query(
      `insert into expense(id,payee,category,amount,incurred,state) values($1,'p',$2,100,now(),'approved')`,
      [expense, catDup],
    )

    // Access and shape.
    const body = { family: 'make', survivor: keep, reason: 'Duplicate entry' }
    assert.equal((await merge(null, dup, body)).status, 401)
    assert.equal((await merge(other, dup, body)).status, 403)
    assert.equal((await merge(sa, dup, body, { nokey: true })).status, 400)
    assert.equal((await merge(sa, dup, body, { match: null })).status, 400)
    assert.equal((await merge(sa, 'nope', body, { match: 1 })).status, 400)
    for (const b of [
      undefined,
      null,
      {},
      { ...body, extra: 1 },
      { ...body, family: 'Make!' },
      { ...body, survivor: 'x' },
      { ...body, reason: ' ' },
      { ...body, reason: 'x'.repeat(501) },
      { family: 'make', survivor: keep },
    ])
      assert.equal((await merge(sa, dup, b)).status, 400, JSON.stringify(b))

    // Refusals leave everything alone.
    await refuse(await merge(sa, randomUUID(), body, { match: 1 }), 404, 'NOT_FOUND')
    await refuse(await merge(sa, dup, { ...body, survivor: randomUUID() }), 404, 'NOT_FOUND')
    await refuse(await merge(sa, dup, body, { match: 99 }), 412, 'STALE_VERSION')
    await refuse(await merge(sa, dup, { ...body, survivor: dup }), 422, 'SAME_REFERENCE')
    await refuse(await merge(sa, dup, { ...body, family: 'color' }), 422, 'FAMILY_MISMATCH')
    await refuse(await merge(sa, dup, { ...body, survivor: color }), 422, 'FAMILY_MISMATCH')
    await refuse(
      await merge(sa, dup, { ...body, survivor: await lookup('make', { active: false }) }),
      422,
      'SURVIVOR_INACTIVE',
    )
    const otherParent = await lookup('model', { parent: keep })
    await refuse(
      await merge(sa, model, { family: 'model', survivor: otherParent, reason: 'x' }),
      422,
      'PARENT_MISMATCH',
    )
    const same = async () =>
      (await q.query('select make from vehicle where id=$1', [vehicle])).rows[0].make
    assert.equal(await same(), dup)
    assert.equal((await row(dup)).active, true)

    // The merge: references move, the duplicate retires, history stays.
    const key = randomUUID(),
      v0 = (await row(dup)).version
    const r1 = await merge(sa, dup, body, { key })
    assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
    const rec = await r1.json()
    assert.deepEqual([rec.id, rec.state, rec.version, rec.related], [dup, 'merged', v0 + 1, [keep]])
    assert.equal(r1.headers.get('etag'), `"${v0 + 1}"`)
    const v = (await q.query('select make,model,version from vehicle where id=$1', [vehicle])).rows[0]
    assert.deepEqual([v.make, v.model, v.version], [keep, model, 2])
    assert.equal((await row(model)).parent, keep)
    assert.equal((await q.query('select make from eligibility where id=$1', [elig])).rows[0].make, keep)
    assert.equal((await row(dup)).active, false)
    assert.equal((await row(keep)).active, true)
    const au = (
      await q.query(`select after_data from audit_event where action='reference_merge' AND target=$1`, [
        dup,
      ])
    ).rows
    assert.equal(au.length, 1)
    assert.deepEqual(au[0].after_data.moved, {
      'vehicle.make': 1,
      'eligibility.make': 1,
      'lookup.parent': 1,
    })
    assert.equal(au[0].after_data.survivor, keep)
    // A replay returns the first receipt; changed content under the key conflicts.
    assert.deepEqual(await (await merge(sa, dup, body, { key, match: v0 })).json(), rec)
    await refuse(
      await merge(sa, dup, { ...body, reason: 'other' }, { key, match: v0 }),
      409,
      'IDEMPOTENCY_CONFLICT',
    )
    assert.equal(
      (await q.query('select version from vehicle where id=$1', [vehicle])).rows[0].version,
      2,
    )

    // Money records keep pointing at the retired value.
    const cat = await merge(sa, catDup, {
      family: 'category',
      survivor: catKeep,
      reason: 'Same category',
    })
    assert.equal(cat.status, 200)
    assert.equal(
      (await q.query('select category from service where id=$1', [service])).rows[0].category,
      catKeep,
    )
    assert.equal(
      (await q.query('select category from expense where id=$1', [expense])).rows[0].category,
      catDup,
    )
    assert.equal(
      (await q.query('select version from expense where id=$1', [expense])).rows[0].version,
      1,
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from expense where id=any($1)', [L.expenses])
    await run('delete from eligibility where id=any($1)', [L.elig])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from service where id=any($1)', [L.services])
    await run('delete from template where id=any($1)', [L.templates])
    await run('delete from policy where id=$1', [policy])
    await run('delete from lookup where parent=any($1)', [L.lookups])
    await run('delete from lookup where id=any($1)', [L.lookups])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
