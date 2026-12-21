require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('sync: offline evidence is replayed against assigned tasks only', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'sy' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    made = [],
    keys = [],
    roles = [],
    lookups = [],
    assets = [],
    L = { requests: [], vehicles: [], templates: [], policies: [], services: [], tasks: [], items: [] }
  let app
  const role = async (name, grants) => {
    const id = randomUUID()
    roles.push(id)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
      id,
      `${name}-${tag}`,
    ])
    for (const op of grants)
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'own',true)`,
        [randomUUID(), id, op],
      )
    return id
  }
  const account = async (name, o = {}) => {
    const { kind = 'staff', r = null, device = 'phone-' + name } = o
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
        [staff, p, 'E' + name + tag, base],
      )
    if (r)
      await q.query(
        `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
        [randomUUID(), staff, r],
      )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,$3,$4,now()+interval '1 hour')`,
      [randomUUID(), p, device, tokenHash(token)],
    )
    return { p, token, staff }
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
  const asset = async (owner, state = 'quarantined') => {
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
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      base,
      tag + 'a',
    ])
    const rSync = await role('sync', ['post_sync_field'])
    const worker = await account('worker', { r: rSync }),
      workerTablet = await account('workertab', { r: rSync }),
      rival = await account('rival', { r: rSync }),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    // The tablet is a second device of the same person.
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'tablet',$3,now()+interval '1 hour')`,
      [randomUUID(), worker.p, tokenHash('tablet-' + tag)],
    )
    const cat = await lookup('category'),
      make = await lookup('make'),
      model = await lookup('model'),
      vehicle = randomUUID(),
      tpl = randomUUID(),
      pol = randomUUID(),
      svc = randomUUID(),
      reqId = randomUUID(),
      item = randomUUID(),
      job = randomUUID(),
      work = randomUUID()
    L.vehicles.push(vehicle)
    L.templates.push(tpl)
    L.policies.push(pol)
    L.services.push(svc)
    L.requests.push(reqId)
    L.items.push(item)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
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
    await q.query(
      `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,NULL,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','undecided','fees')`,
      [reqId, 'R' + randomUUID().slice(0, 12), vehicle],
    )
    await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [item, reqId, svc])
    await q.query(
      `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,'active')`,
      [job, 'J' + randomUUID().slice(0, 12), reqId, vehicle, worker.staff],
    )
    await q.query(
      `insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s','in_progress')`,
      [work, 'W' + randomUUID().slice(0, 12), job, item],
    )
    const task = async (o) => {
      const id = randomUUID()
      L.tasks.push(id)
      await q.query(
        `insert into task(id,department,role,request,job,work,kind,target_type,target,owner,claimed,state) values($1,$2,$3,$4,$5,$6,'k','t',$7,$8,$9,$10)`,
        [
          id,
          base,
          rSync,
          o.request ?? null,
          o.job ?? null,
          o.work ?? null,
          randomUUID(),
          o.owner ?? null,
          o.owner ? new Date() : null,
          o.state ?? 'claimed',
        ],
      )
      return id
    }
    const tWork = await task({ owner: worker.staff, request: reqId, job, work }),
      tJob = await task({ owner: worker.staff, request: reqId, job }),
      tReq = await task({ owner: worker.staff, request: reqId }),
      tNone = await task({ owner: worker.staff }),
      tQueued = await task({ request: reqId, state: 'queued' }),
      tSubmitted = await task({ owner: worker.staff, request: reqId, state: 'submitted' }),
      tTheirs = await task({ owner: rival.staff, request: reqId })
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/sync/field'
    const post = (u, body, key = randomUUID(), token) => {
      keys.push(key)
      return fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + (token ?? u.token) } : {}),
          'idempotency-key': key,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const ev = (target, assetIds, o = {}) => ({
      client_id: randomUUID(),
      target,
      version_seen: 1,
      captured: new Date(Date.now() - 60000).toISOString(),
      assets: assetIds,
      ...o,
    })
    const run = async (u, events, o = {}) => {
      const r = await post(u, { events }, o.key, o.token)
      assert.equal(r.status, 200, await r.clone().text())
      return (await r.json()).results
    }
    const refs = async (a) =>
      (await q.query(`select target_type,target,purpose,visibility from attachment where asset=$1`, [a]))
        .rows

    // Access and validation.
    assert.equal((await post(null, { events: [] })).status, 401)
    for (const u of [nobody, cust])
      assert.equal((await post(u, { events: [ev(tWork, [randomUUID()])] })).status, 403)
    const a0 = await asset(worker.p)
    const good = ev(tWork, [a0])
    for (const bad of [
      undefined,
      null,
      {},
      { events: [] },
      { events: 'x' },
      { events: [good], extra: 1 },
      { events: [{ ...good, extra: 1 }] },
      { events: [{ ...good, assets: [] }] },
      { events: [{ ...good, assets: [a0, a0] }] },
      { events: [{ ...good, client_id: 'x' }] },
      { events: [{ ...good, version_seen: -1 }] },
      { events: [{ ...good, version_seen: 1.5 }] },
      { events: [{ ...good, captured: 'yesterday' }] },
      { events: [{ ...good, assets: undefined }] },
      { events: [good, good] },
      { events: Array.from({ length: 51 }, () => ev(tWork, [a0])) },
    ])
      assert.equal((await post(worker, bad)).status, 400, JSON.stringify(bad)?.slice(0, 80))
    assert.equal(
      (
        await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + worker.token },
          body: JSON.stringify({ events: [good] }),
        })
      ).status,
      400,
      'key required',
    )

    // Applied: the reference lands on the most specific record the task has.
    const aW = await asset(worker.p),
      aJ = await asset(worker.p, 'clean'),
      aR = await asset(worker.p),
      aN = await asset(worker.p)
    const evW = ev(tWork, [aW]),
      evJ = ev(tJob, [aJ]),
      evR = ev(tReq, [aR]),
      evN = ev(tNone, [aN])
    const k = randomUUID()
    const res = await run(worker, [evW, evJ, evR, evN], { key: k })
    assert.deepEqual(
      res.map((r) => [r.client_id, r.outcome]),
      [
        [evW.client_id, 'applied'],
        [evJ.client_id, 'applied'],
        [evR.client_id, 'applied'],
        [evN.client_id, 'rejected'],
      ],
    )
    assert.equal(res[0].current_version, 1)
    assert.deepEqual(await refs(aW), [
      { target_type: 'work_order', target: work, purpose: 'field_evidence', visibility: 'related' },
    ])
    assert.deepEqual((await refs(aJ))[0].target_type, 'job')
    assert.deepEqual((await refs(aR))[0].target_type, 'request')
    assert.deepEqual(await refs(aN), [], 'a task with no record cannot take evidence')
    // Replaying the whole request returns the same results and writes nothing.
    assert.deepEqual(await run(worker, [evW, evJ, evR, evN], { key: k }), res)
    assert.equal((await post(worker, { events: [evW] }, k)).status, 409, 'same key other content')
    // A new request key with the same items: applied stays final, nothing is duplicated.
    const again = await run(worker, [evW])
    assert.equal(again[0].outcome, 'applied')
    assert.equal((await refs(aW)).length, 1)
    assert.equal(
      (
        await q.query(`select count(*)::int c from sync_item where staff=$1 AND client_id=$2`, [
          worker.staff,
          evW.client_id,
        ])
      ).rows[0].c,
      1,
    )
    // No state moves and no approval is made.
    assert.deepEqual((await q.query('select state,version from task where id=$1', [tWork])).rows[0], {
      state: 'claimed',
      version: 1,
    })
    assert.equal(
      (
        await q.query(
          `select count(*)::int c from audit_event where action='sync_apply' AND target=$1`,
          [tWork],
        )
      ).rows[0].c,
      1,
    )

    // Rejected: not theirs, not held, not finished uploading, not theirs to attach.
    const aX = await asset(worker.p),
      aPending = await asset(worker.p, 'pending'),
      aRejected = await asset(worker.p, 'rejected'),
      aRival = await asset(rival.p)
    const rej = await run(worker, [
      ev(tTheirs, [aX]),
      ev(tQueued, [aX]),
      ev(tSubmitted, [aX]),
      ev(randomUUID(), [aX]),
      ev(tReq, [aPending]),
      ev(tReq, [aRejected]),
      ev(tReq, [aRival]),
      ev(tReq, [randomUUID()]),
      ev(tReq, [aX], { captured: new Date(Date.now() + 3600_000).toISOString() }),
    ])
    assert.deepEqual(
      rej.map((r) => r.outcome),
      Array(9).fill('rejected'),
    )
    assert.deepEqual(
      [rej[0].current_version, rej[3].current_version],
      [0, 0],
      'a stranger task looks missing',
    )
    assert.equal(rej[4].current_version, 1)
    assert.deepEqual(await refs(aX), [])
    assert.deepEqual(await refs(aRival), [])
    // The rival's own task is theirs alone.
    assert.equal((await run(rival, [ev(tTheirs, [aRival])]))[0].outcome, 'applied')
    assert.equal((await run(rival, [ev(tWork, [await asset(rival.p)])]))[0].outcome, 'rejected')

    // Conflict: the task moved on since the device last saw it. A retry with fresh knowledge applies.
    await q.query(`update task set version=version+1 where id=$1`, [tReq])
    const aC = await asset(worker.p)
    const stale = ev(tReq, [aC], { version_seen: 1 })
    const c1 = await run(worker, [stale])
    assert.deepEqual([c1[0].outcome, c1[0].current_version], ['conflict', 2])
    assert.deepEqual(await refs(aC), [])
    assert.equal(
      (await q.query(`select outcome from sync_item where client_id=$1`, [stale.client_id])).rows[0]
        .outcome,
      'conflict',
    )
    const retry = await run(worker, [{ ...stale, version_seen: 2 }])
    assert.deepEqual([retry[0].outcome, retry[0].current_version], ['applied', 2])
    assert.equal((await refs(aC)).length, 1)
    assert.equal(
      (await q.query(`select count(*)::int c from sync_item where client_id=$1`, [stale.client_id]))
        .rows[0].c,
      1,
      'one row per client item',
    )
    // Per-device identity: the same client id on another device is its own item.
    const asTablet = await run(
      worker,
      [ev(tJob, [await asset(worker.p)], { client_id: evJ.client_id })],
      { token: 'tablet-' + tag },
    )
    assert.equal(asTablet[0].outcome, 'applied')
    assert.equal(
      (await q.query(`select count(*)::int c from sync_item where client_id=$1`, [evJ.client_id]))
        .rows[0].c,
      2,
    )
    // Grants are live.
    await q.query(`update grant_rule set active=false where operation='post_sync_field' AND role=$1`, [
      rSync,
    ])
    assert.equal((await post(worker, { events: [ev(tWork, [a0])] })).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where target=any($1) OR actor=any($2)', [L.tasks, made])
    await run('delete from sync_item where staff in (select id from staff where actor=any($1))', [made])
    await run('delete from attachment where asset=any($1)', [assets])
    await run('delete from asset where id=any($1)', [assets])
    await run('delete from task where id=any($1)', [L.tasks])
    await run('delete from work_order where job in (select id from job where request=any($1))', [
      L.requests,
    ])
    await run('delete from job where request=any($1)', [L.requests])
    await run('delete from request_item where id=any($1)', [L.items])
    await run('delete from request where id=any($1)', [L.requests])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from service where id=any($1)', [L.services])
    await run('delete from template where id=any($1)', [L.templates])
    await run('delete from policy where id=any($1)', [L.policies])
    await run('delete from lookup where id=any($1)', [lookups])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from department where id=$1', [base])
    await q.end().catch(() => {})
  }
})
