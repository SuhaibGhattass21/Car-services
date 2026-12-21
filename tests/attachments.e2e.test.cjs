require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('attachments: visibility widens reach step by step', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'at' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    other = randomUUID(),
    made = [],
    keys = [],
    roles = [],
    lookups = [],
    assets = [],
    L = { requests: [], items: [], services: [], templates: [], policies: [], vehicles: [] }
  let app
  const role = async (name, scope) => {
    const id = randomUUID()
    roles.push(id)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
      id,
      `${name}-${tag}`,
    ])
    for (const op of ['get_attachments', 'get_attachments_id', 'post_attachments'])
      await q.query(`insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`, [
        randomUUID(),
        id,
        op,
        scope,
      ])
    return id
  }
  const account = async (name, o = {}) => {
    const { kind = 'staff', dept = base, r = null } = o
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
    else
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, dept],
      )
    if (r)
      await q.query(
        `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
        [randomUUID(), staff, r],
      )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, staff, customer }
  }
  const lookup = async (family) => {
    const id = randomUUID()
    lookups.push(id)
    await q.query(
      `insert into lookup(id,family,code,label_en,label_ar,active) values($1,$2,$3,'x','x',true)`,
      [id, family, 'c' + id.slice(0, 8)],
    )
    return id
  }
  const asset = async (owner, state = 'clean') => {
    const id = randomUUID()
    assets.push(id)
    await q.query(
      `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/jpeg',10,'c',$4)`,
      [id, owner, 'k/' + id, state],
    )
    return id
  }
  try {
    await q.connect()
    for (const [id, c] of [
      [base, 'a'],
      [other, 'b'],
    ])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [id, tag + c],
      )
    const R = {
      org: await role('org', 'organization'),
      dept: await role('dept', 'department'),
      asg: await role('asg', 'assigned'),
    }
    const sa = await account('sa', { r: R.org }),
      tech = await account('tech', { r: R.asg }),
      mate = await account('mate', { r: R.dept }),
      mateOther = await account('mateo', { dept: other, r: R.dept }),
      idle = await account('idle', { r: R.asg }),
      nobody = await account('nobody'),
      custA = await account('ca', { kind: 'customer' }),
      custB = await account('cb', { kind: 'customer' })
    const cat = await lookup('category'),
      make = await lookup('make'),
      model = await lookup('model')
    const vehicle = randomUUID(),
      custody = randomUUID()
    L.vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),'held')`, [
      custody,
      vehicle,
    ])
    const tpl = randomUUID(),
      pol = randomUUID(),
      svc = randomUUID()
    L.templates.push(tpl)
    L.policies.push(pol)
    L.services.push(svc)
    await q.query(
      `insert into template(id,kind,code,revision,rules,state) values($1,'workflow',$2,1,'{}','published')`,
      [tpl, 't' + tpl.slice(0, 8)],
    )
    await q.query(
      `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','approved')`,
      [pol, 'f' + pol.slice(0, 8)],
    )
    await q.query(
      `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'T','T','d','d','emergency','["roadside"]','review',$4,$4,$4,$5,true)`,
      [svc, 's' + svc.slice(0, 8), cat, tpl, pol],
    )
    const request = async (owner) => {
      const id = randomUUID(),
        item = randomUUID(),
        job = randomUUID(),
        work = randomUUID(),
        handover = randomUUID()
      L.requests.push(id)
      L.items.push(item)
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','undecided','fees')`,
        [id, 'R' + randomUUID().slice(0, 12), owner, vehicle],
      )
      await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [item, id, svc])
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,'active')`,
        [job, 'J' + randomUUID().slice(0, 12), id, vehicle, sa.staff],
      )
      await q.query(
        `insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s','in_progress')`,
        [work, 'W' + randomUUID().slice(0, 12), job, item],
      )
      await q.query(
        `insert into handover(id,custody,job,kind,from_party,to_party,location,captured,state) values($1,$2,$3,'pickup','a','b','l',now(),'draft')`,
        [handover, custody, job],
      )
      return { request: id, job, work_order: work, handover }
    }
    const A = await request(custA.customer),
      B = await request(custB.customer)
    const task = (dept, owner, req) =>
      q.query(
        `insert into task(id,department,role,request,kind,target_type,target,owner,claimed,state) values($1,$2,$3,$4,'k','t',$5,$6,$7,$8)`,
        [
          randomUUID(),
          dept,
          R.org,
          req,
          randomUUID(),
          owner,
          owner ? new Date() : null,
          owner ? 'claimed' : 'queued',
        ],
      )
    await task(base, tech.staff, A.request) // tech holds a task on request A; the base department too
    await task(other, null, B.request)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const call = (path, method, u, body, key) => {
      if (key) keys.push(key)
      return fetch(root + '/attachments' + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(key ? { 'idempotency-key': key } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const post = (u, body, key = randomUUID()) => call('', 'POST', u, body, key)
    const refuse = async (r, status, code) => {
      const b = await r.json()
      assert.deepEqual([r.status, b.code], [status, code], JSON.stringify(b))
    }
    const body = (a, target_type, target, o = {}) => ({
      asset: a,
      target_type,
      target,
      purpose: 'photo',
      visibility: 'operations',
      ...o,
    })
    const ids = async (u, qs = '') => {
      const r = await call('?limit=100' + qs, 'GET', u)
      assert.equal(r.status, 200)
      return (await r.json()).items.map((x) => x.id)
    }

    // Access.
    assert.equal((await call('', 'GET')).status, 401)
    assert.equal((await post(null, body(randomUUID(), 'request', A.request))).status, 401)
    for (const u of [nobody]) {
      assert.equal((await call('', 'GET', u)).status, 403)
      assert.equal((await post(u, body(randomUUID(), 'request', A.request))).status, 403)
    }
    // Validation.
    const a0 = await asset(tech.p)
    for (const bad of [
      null,
      {},
      body(a0, 'planet', A.request),
      body(a0, 'request', 'x'),
      body(a0, 'request', A.request, { purpose: 'Bad Purpose' }),
      body(a0, 'request', A.request, { visibility: 'everyone' }),
      body('x', 'request', A.request),
      { ...body(a0, 'request', A.request), extra: 1 },
      { ...body(a0, 'request', A.request), purpose: undefined },
    ])
      assert.equal((await post(tech, bad)).status, 400, JSON.stringify(bad))
    assert.equal(
      (await call('', 'POST', tech, body(a0, 'request', A.request))).status,
      400,
      'key required',
    )
    for (const bad of ['?asset=x', '?limit=0', '?cursor=zz', '?state=a'])
      assert.equal((await call(bad, 'GET', sa)).status, 400, bad)
    assert.equal((await call('/nope', 'GET', sa)).status, 400)
    assert.equal((await call('/' + randomUUID(), 'GET', sa)).status, 404)

    // Create: reach to the record, and a clean file you own.
    await refuse(await post(tech, body(a0, 'request', randomUUID())), 404, 'NOT_FOUND')
    await refuse(await post(tech, body(a0, 'request', B.request)), 404, 'NOT_FOUND')
    await refuse(await post(idle, body(await asset(idle.p), 'request', A.request)), 404, 'NOT_FOUND')
    await refuse(await post(mateOther, body(await asset(mateOther.p), 'job', A.job)), 404, 'NOT_FOUND')
    await refuse(await post(tech, body(await asset(sa.p), 'request', A.request)), 422, 'INVALID_ASSET')
    await refuse(
      await post(tech, body(await asset(tech.p, 'quarantined'), 'request', A.request)),
      422,
      'INVALID_ASSET',
    )
    await refuse(await post(tech, body(randomUUID(), 'request', A.request)), 422, 'INVALID_ASSET')
    const k = randomUUID()
    const r1 = await post(tech, body(a0, 'request', A.request, { visibility: 'related' }), k)
    assert.equal(r1.status, 200)
    const rec = await r1.json()
    assert.deepEqual([rec.version, rec.state], [1, 'attached'])
    assert.deepEqual(
      await (await post(tech, body(a0, 'request', A.request, { visibility: 'related' }), k)).json(),
      rec,
      'replay',
    )
    assert.equal(
      (await post(tech, body(a0, 'request', A.request), k)).status,
      409,
      'same key other content',
    )
    await refuse(
      await post(tech, body(a0, 'request', A.request, { visibility: 'private' })),
      409,
      'DUPLICATE_ATTACHMENT',
    )
    assert.equal(
      (await post(tech, body(a0, 'request', A.request, { purpose: 'other' }))).status,
      200,
      'another purpose',
    )
    // The same record reached through any of its parts.
    const mk = async (u, type, vis) =>
      (await (await post(u, body(await asset(u.p), type, A[type], { visibility: vis }))).json()).id
    const att = {
      priv: await mk(tech, 'job', 'private'),
      rel: await mk(tech, 'work_order', 'related'),
      ops: await mk(tech, 'handover', 'operations'),
      cus: rec.id,
    }
    att.cus = await mk(tech, 'request', 'customer')
    assert.equal(
      (await post(sa, body(await asset(sa.p), 'request', B.request))).status,
      200,
      'organization reaches everything',
    )

    // Customers attach to their own request or job only.
    const ca0 = await asset(custA.p)
    for (const [type, target] of [
      ['work_order', A.work_order],
      ['handover', A.handover],
      ['request', B.request],
      ['job', B.job],
    ])
      await refuse(await post(custA, body(await asset(custA.p), type, target)), 404, 'NOT_FOUND')
    const own = await post(custA, body(ca0, 'request', A.request, { visibility: 'customer' }))
    assert.equal(own.status, 200)
    const ownId = (await own.json()).id
    const own2 = (
      await (
        await post(custA, body(await asset(custA.p), 'job', A.job, { visibility: 'operations' }))
      ).json()
    ).id

    // Reads: the uploader and organization see all; widening visibility widens reach.
    const sees = async (u) => {
      const got = new Set(await ids(u))
      return Object.fromEntries(
        Object.entries({ ...att, own: ownId, own2 }).map(([n, id]) => [n, got.has(id)]),
      )
    }
    assert.deepEqual(await sees(sa), {
      priv: true,
      rel: true,
      ops: true,
      cus: true,
      own: true,
      own2: true,
    })
    assert.deepEqual(
      await sees(tech),
      { priv: true, rel: true, ops: true, cus: true, own: true, own2: true },
      'assignee: own uploads and everything related or wider',
    )
    assert.deepEqual(
      await sees(mate),
      { priv: false, rel: false, ops: true, cus: true, own: true, own2: true },
      'department: operations and customer only',
    )
    assert.deepEqual(await sees(mateOther), {
      priv: false,
      rel: false,
      ops: false,
      cus: false,
      own: false,
      own2: false,
    })
    assert.deepEqual(await sees(idle), {
      priv: false,
      rel: false,
      ops: false,
      cus: false,
      own: false,
      own2: false,
    })
    assert.deepEqual(
      await sees(custA),
      { priv: false, rel: false, ops: false, cus: true, own: true, own2: true },
      'customer: visibility customer, plus their own uploads',
    )
    assert.deepEqual(await sees(custB), {
      priv: false,
      rel: false,
      ops: false,
      cus: false,
      own: false,
      own2: false,
    })
    // A read by id follows the same rule, and a hidden row looks missing.
    for (const [u, id, status] of [
      [mate, att.priv, 404],
      [mate, att.ops, 200],
      [custA, att.ops, 404],
      [custA, att.cus, 200],
      [custB, att.cus, 404],
      [idle, att.cus, 404],
      [sa, att.priv, 200],
      [tech, att.priv, 200],
    ])
      assert.equal((await call('/' + id, 'GET', u)).status, status, `${id} ${status}`)
    const one = await call('/' + att.cus, 'GET', custA)
    assert.equal(one.headers.get('cache-control'), 'no-store')
    assert.ok(one.headers.get('etag'))
    assert.deepEqual(Object.keys(await one.json()).sort(), [
      'asset',
      'created_at',
      'id',
      'purpose',
      'target',
      'target_type',
      'updated_at',
      'version',
      'visibility',
    ])
    // Filters narrow and never widen.
    assert.deepEqual((await ids(sa, '&asset=' + a0)).length, 2)
    assert.deepEqual(
      (await ids(mate, '&asset=' + a0)).length,
      1,
      'only the operations one, not the related one',
    )
    // Paging: the cursor is bound to its filters.
    const page = await (await call('?limit=1', 'GET', sa)).json()
    assert.ok(page.next_cursor)
    assert.equal(
      (await call('?limit=1&asset=' + a0 + '&cursor=' + encodeURIComponent(page.next_cursor), 'GET', sa))
        .status,
      400,
    )
    assert.equal(
      (await call('?limit=1&cursor=' + encodeURIComponent(page.next_cursor), 'GET', sa)).status,
      200,
    )
    // Grants are live.
    await q.query(`update grant_rule set active=false where operation='get_attachments' AND role=$1`, [
      R.dept,
    ])
    assert.equal((await call('', 'GET', mate)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const atts = (
      await q
        .query('select id from attachment where asset=any($1)', [assets])
        .catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where target=any($1)', [atts])
    await run('delete from attachment where id=any($1)', [atts])
    await run('delete from asset where id=any($1)', [assets])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from task where department=any($1)', [[base, other]])
    await run('delete from handover where job in (select id from job where request=any($1))', [
      L.requests,
    ])
    await run('delete from work_order where job in (select id from job where request=any($1))', [
      L.requests,
    ])
    await run('delete from job where request=any($1)', [L.requests])
    await run('delete from custody where vehicle=any($1)', [L.vehicles])
    await run('delete from request_item where id=any($1)', [L.items])
    await run('delete from request where id=any($1)', [L.requests])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from service where id=any($1)', [L.services])
    await run('delete from template where id=any($1)', [L.templates])
    await run('delete from policy where id=any($1)', [L.policies])
    await run('delete from lookup where id=any($1)', [lookups])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=any($1)', [[base, other]])
    await q.end().catch(() => {})
  }
})
