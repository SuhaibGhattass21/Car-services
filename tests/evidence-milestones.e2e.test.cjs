require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('milestones: publish a safe update and queue one notification', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'ms' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    roles = [],
    keys = [],
    jobs = [],
    requests = [],
    vehicles = [],
    lookups = [],
    assets = []
  let app
  const account = async (kind, grants = []) => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      id = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : 'st-' + p.slice(0, 8),
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
    ])
    if (kind === 'customer')
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
        [id, p],
      )
    else {
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [id, p, 'E' + p.slice(0, 8), dept],
      )
      if (grants.length) {
        const r = randomUUID()
        roles.push(r)
        await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
          r,
          'r' + r.slice(0, 12) + tag,
        ])
        for (const [op, scope] of grants)
          await q.query(
            `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
            [randomUUID(), r, op, scope],
          )
        await q.query(
          `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
          [randomUUID(), id, r],
        )
      }
    }
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, id }
  }
  const lookup = async (family, parent = null) => {
    const id = randomUUID()
    lookups.push(id)
    await q.query(
      `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,'x','x',true)`,
      [id, family, 'c' + id.slice(0, 8), parent],
    )
    return id
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      dept,
      tag,
    ])
    const ops = await account('staff', [['post_jobs_id_milestones', 'organization']]),
      lim = await account('staff', [['post_jobs_id_milestones', 'assigned']]),
      nobody = await account('staff'),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const make = await lookup('make'),
      model = await lookup('model', make)
    const vehicle = randomUUID()
    vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const job = async (coordinator, state = 'active') => {
      const req = randomUUID(),
        id = randomUUID()
      requests.push(req)
      jobs.push(id)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state,creator)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed',$4)`,
        [req, 'R' + req.slice(0, 12), vehicle, cust.p],
      )
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,$6)`,
        [id, 'J' + id.slice(0, 12), req, vehicle, coordinator, state],
      )
      return { id, req }
    }
    const J = await job(ops.id),
      JL = await job(lim.id),
      JT = await job(ops.id, 'terminated')
    const asset = async (owner, state = 'clean') => {
      const id = randomUUID()
      assets.push(id)
      await q.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/png',10,'c',$4)`,
        [id, owner, 'k-' + id + tag, state],
      )
      return id
    }
    const photo = await asset(ops.p),
      dirty = await asset(ops.p, 'quarantined'),
      foreign = await asset(cust.p)
    const publish = (job, body, u = ops, key = randomUUID()) => {
      keys.push(key)
      return fetch(`${root}/jobs/${job}/milestones`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(key ? { 'idempotency-key': key } : {}),
        },
        body: JSON.stringify(body),
      })
    }
    const refused = async (r, status, c) => {
      assert.equal(r.status, status, c)
      assert.equal((await r.json()).code, c)
    }
    const base = {
      code: 'dispatched',
      message_ar: 'تم إرسال الفريق',
      message_en: 'The team is on the way',
    }
    const count = async (sql, p) => (await q.query(sql, p)).rows[0].n
    const queued = (j) =>
      count(`select count(*)::int n from outbox where dedupe like $1`, [`milestone:${j}:%`])

    // Access and input
    assert.equal((await publish(J.id, base, null)).status, 401)
    assert.equal((await publish(J.id, base, nobody)).status, 403)
    assert.equal((await publish(J.id, base, cust)).status, 403)
    for (const bad of [
      {},
      { ...base, code: 'internal_note' },
      { ...base, code: undefined },
      { ...base, message_en: ' ' },
      { ...base, message_ar: undefined },
      { ...base, eta: '2030-01-01' },
      { ...base, extra: 1 },
      { ...base, evidence: [photo, photo] },
      { ...base, evidence: ['no'] },
    ])
      assert.equal((await publish(J.id, bad)).status, 400, JSON.stringify(bad))
    assert.equal((await publish(J.id, base, ops, '')).status, 400)
    assert.equal((await publish('nope', base)).status, 400)
    assert.equal((await publish(randomUUID(), base)).status, 404)
    assert.equal((await publish(J.id, base, lim)).status, 404) // outside the assigned reach
    await refused(await publish(JT.id, base), 409, 'JOB_TERMINATED')
    await refused(
      await publish(J.id, { ...base, eta: new Date(Date.now() - 3600000).toISOString() }),
      422,
      'ETA_IN_PAST',
    )
    await refused(await publish(J.id, { ...base, evidence: [dirty] }), 422, 'INVALID_ASSET')
    await refused(await publish(J.id, { ...base, evidence: [foreign] }), 422, 'INVALID_ASSET')
    assert.equal(await count('select count(*)::int n from milestone where job=$1', [J.id]), 0)
    assert.equal(await queued(J.id), 0)

    // Publish: the milestone and its single queued notification appear together
    const k = randomUUID()
    const eta = new Date(Date.now() + 3600000).toISOString()
    const r1 = await publish(J.id, { ...base, eta, evidence: [photo] }, ops, k)
    assert.equal(r1.status, 201)
    const m1 = await r1.json()
    assert.equal(m1.state, 'published')
    assert.deepEqual(m1.related, [J.id])
    const row = (await q.query('select * from milestone where id=$1', [m1.id])).rows[0]
    assert.deepEqual(
      [row.job, row.code, row.publisher, row.message_en],
      [J.id, 'dispatched', ops.id, base.message_en],
    )
    assert.equal(row.eta.toISOString(), eta)
    const att = (
      await q.query(`select visibility from attachment where target=$1 and asset=$2`, [m1.id, photo])
    ).rows
    assert.deepEqual(att, [{ visibility: 'customer' }])
    const ob = (await q.query(`select * from outbox where aggregate=$1`, [m1.id])).rows
    assert.equal(ob.length, 1)
    assert.deepEqual(
      [ob[0].topic, ob[0].dedupe, ob[0].attempts, ob[0].delivered],
      ['milestone.published', `milestone:${J.id}:dispatched`, 0, null],
    )
    assert.deepEqual(ob[0].payload, { milestone: m1.id, job: J.id, request: J.req, code: 'dispatched' })
    assert.ok(!JSON.stringify(ob[0].payload).includes(base.message_en)) // ids only
    // A retry replays; the same progress point is not published or notified twice
    assert.equal(
      (await (await publish(J.id, { ...base, eta, evidence: [photo] }, ops, k)).json()).id,
      m1.id,
    )
    await refused(
      await publish(J.id, { ...base, message_en: 'Different words' }),
      409,
      'ALREADY_PUBLISHED',
    )
    assert.equal(await count('select count(*)::int n from milestone where job=$1', [J.id]), 1)
    assert.equal(await queued(J.id), 1)
    assert.equal((await publish(J.id, { ...base, code: 'arrived' })).status, 201)
    assert.equal(await queued(J.id), 2)
    // Assigned staff publish for the jobs they are assigned to
    assert.equal((await publish(JL.id, base, lim)).status, 201)
    // If the notification cannot be queued, the milestone is not published either
    await q.query(
      `insert into outbox(id,topic,aggregate,revision,payload,dedupe,attempts,available) values($1,'x',$2,1,'{}',$3,0,now())`,
      [randomUUID(), randomUUID(), `milestone:${J.id}:in_repair`],
    )
    const failed = await publish(J.id, { ...base, code: 'in_repair' })
    assert.notEqual(failed.status, 201)
    assert.equal(
      await count(`select count(*)::int n from milestone where job=$1 and code='in_repair'`, [J.id]),
      0,
    )
    assert.equal(
      await count(
        `select count(*)::int n from attachment where target in (select id from milestone where job=$1)`,
        [J.id],
      ),
      1,
    )
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run(
      `delete from outbox where dedupe like any (select 'milestone:' || j || ':%' from unnest($1::uuid[]) j)`,
      [jobs],
    )
    await run('delete from attachment where target in (select id from milestone where job=any($1))', [
      jobs,
    ])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from milestone where job=any($1)', [jobs])
    await run('delete from dedup where key=any($1)', [keys])
    if (app) await app.close().catch(() => {})
    await run('delete from job where id=any($1)', [jobs])
    await run('delete from request where id=any($1)', [requests])
    await run('delete from vehicle where id=any($1)', [vehicles])
    await run('delete from asset where id=any($1)', [assets])
    await run('delete from lookup where id=any($1)', [[...lookups].reverse()])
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
