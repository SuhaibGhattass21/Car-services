require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { Connections } = require('../dist/platform/connections')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')
const {
  NotificationWorkerService,
} = require('../dist/modules/evidence/application/services/notification-worker.service')
const {
  OutboxRepository,
} = require('../dist/modules/evidence/infrastructure/persistence/outbox.repository')
const {
  DeliveryRepository,
} = require('../dist/modules/evidence/infrastructure/persistence/delivery.repository')
const {
  UnavailablePush,
} = require('../dist/modules/evidence/infrastructure/adapters/unavailable-push.adapter')
const {
  PushRejected,
  PushUnavailable,
} = require('../dist/modules/evidence/application/ports/push-sender.port')
const { backoffSeconds, MAX_ATTEMPTS } = require('../dist/modules/evidence/domain/rules/delivery.rules')

/** A push provider the test controls. It remembers what it accepted under each key, like a real one. */
class FakePush {
  enabled = true
  down = false
  crashAfterAccept = false
  bad = new Set()
  accepted = new Map()
  sent = []
  async reconcile(key) {
    return this.accepted.has(key) ? { reference: this.accepted.get(key) } : null
  }
  async send(i) {
    this.sent.push(i)
    if (this.down) throw new PushUnavailable()
    if (this.bad.has(i.token)) throw new PushRejected()
    const reference = 'ref-' + (this.accepted.size + 1)
    this.accepted.set(i.key, reference)
    if (this.crashAfterAccept) {
      this.crashAfterAccept = false
      throw new PushUnavailable() // accepted by the provider, but we never heard back
    }
    return { reference }
  }
}

test('notification worker: deliver announced milestones once, safely', { timeout: 240000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'nw' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    roles = [],
    keys = [],
    jobs = [],
    requests = [],
    vehicles = [],
    lookups = [],
    milestones = [],
    extra = []
  const conns = new Connections()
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
    await conns.open()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      dept,
      tag,
    ])
    const ops = await account('staff', [['post_jobs_id_milestones', 'organization']]),
      cust = await account('customer'),
      other = await account('customer')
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
    const job = async (owner) => {
      const req = randomUUID(),
        id = randomUUID()
      requests.push(req)
      jobs.push(id)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed')`,
        [req, 'R' + req.slice(0, 12), vehicle],
      )
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,state,owner) values($1,$2,$3,$4,$5,'active',$6)`,
        [id, 'J' + id.slice(0, 12), req, vehicle, ops.id, owner?.id ?? null],
      )
      return id
    }
    const J = await job(cust)
    const call = (path, u, o = {}) => {
      const key = o.key ?? (o.method === 'POST' ? randomUUID() : null)
      if (key) keys.push(key)
      return fetch(root + path, {
        method: o.method ?? 'GET',
        headers: {
          ...(o.body ? { 'content-type': 'application/json' } : {}),
          authorization: 'Bearer ' + u.token,
          ...(key ? { 'idempotency-key': key } : {}),
        },
        body: o.body ? JSON.stringify(o.body) : undefined,
      })
    }
    // Milestones are published through the real endpoint, which queues the event in the same transaction.
    const publish = async (j, code) => {
      const r = await call(`/jobs/${j}/milestones`, ops, {
        method: 'POST',
        body: { code, message_ar: 'رسالة', message_en: 'Update ' + code },
      })
      assert.equal(r.status, 201, 'publish ' + code)
      const id = (await r.json()).id
      milestones.push(id)
      return id
    }
    const device = async (u, token) => {
      const r = await call('/devices/register', u, {
        method: 'POST',
        body: { platform: 'android', push_token: token },
      })
      assert.equal(r.status, 201)
      return (await r.json()).id
    }
    const aggs = [] // the events this test owns; a worker never touches anyone else's
    const worker = (push) =>
      new NotificationWorkerService(
        new OutboxRepository(conns.db, aggs),
        new DeliveryRepository(conns.db),
        push,
      )
    const watch = (id) => (aggs.push(id), id)
    const notes = async (m) =>
      (await q.query('select * from notification where milestone=$1 order by channel', [m])).rows
    const event = async (m) => (await q.query('select * from outbox where aggregate=$1', [m])).rows[0]
    const due = (m) => q.query(`update outbox set available=now() where aggregate=$1`, [m])
    const mine = async (u) => (await (await call('/me/notifications', u)).json()).items

    // In-app first: with no push provider, a published milestone still reaches the customer, once
    const m1 = watch(await publish(J, 'dispatched'))
    // The backlog shows what is waiting, and nothing else
    assert.deepEqual(await worker(new UnavailablePush()).backlog(), {
      due: 1,
      waiting: 0,
      exhausted: 0,
      oldest_due_seconds: 0,
    })
    assert.equal((await event(m1)).attempts, 0)
    assert.deepEqual(await worker(new UnavailablePush()).runOnce(), {
      delivered: 1,
      retried: 0,
      parked: 0,
    })
    const n1 = await notes(m1)
    assert.deepEqual(
      n1.map((n) => [n.channel, n.state, n.template_code]),
      [['in_app', 'sent', 'milestone_dispatched']],
    )
    assert.equal(n1[0].customer, cust.id)
    assert.ok((await event(m1)).delivered)
    assert.deepEqual(
      (await mine(cust)).map((x) => x.id),
      [n1[0].id],
    )
    assert.deepEqual(await mine(other), [])
    assert.deepEqual(await worker(new UnavailablePush()).runOnce(), {
      delivered: 0,
      retried: 0,
      parked: 0,
    })

    // Push: each active device is sent to once, under its own key, and the reference is kept
    const push = new FakePush()
    const t1 = 'tok-one-' + tag + '-xxxxxxxx'
    const d1 = await device(cust, t1)
    const m2 = watch(await publish(J, 'arrived'))
    assert.deepEqual(await worker(push).runOnce(), { delivered: 1, retried: 0, parked: 0 })
    const n2 = await notes(m2)
    assert.deepEqual(
      n2.map((n) => [n.channel, n.state]),
      [
        ['in_app', 'sent'],
        ['push', 'sent'],
      ],
    )
    assert.equal(push.sent.length, 1)
    assert.equal(push.sent[0].token, t1) // the token is opened only for the call
    assert.equal(push.sent[0].key, `milestone:${m2}:${cust.id}:push:${d1}`)
    const sentAudit = (
      await q.query(
        `select after_data from audit_event where target=$1 and action='notification_sent'`,
        [n2[1].id],
      )
    ).rows
    assert.deepEqual(
      sentAudit.map((a) => a.after_data),
      [{ references: ['ref-1'] }],
    )
    // No secret ever lands in the history, the event or its payload
    const everything = JSON.stringify([
      (await q.query('select payload,error from outbox where aggregate=$1', [m2])).rows,
      (await q.query('select after_data from audit_event where target=any($1)', [n2.map((n) => n.id)]))
        .rows,
      n2,
    ])
    assert.ok(!everything.includes(t1))
    assert.ok(!everything.includes('Update arrived'), 'the event carries ids, not the message')
    // The same event again changes nothing: no new message, no new send
    await q.query(`update outbox set delivered=NULL,attempts=0,available=now() where aggregate=$1`, [m2])
    assert.equal((await worker(push).runOnce()).delivered, 1)
    assert.equal((await notes(m2)).length, 2)
    assert.equal(push.sent.length, 1)

    // The provider is down: the message waits with growing pauses, the in-app history is already there
    const m3 = watch(await publish(J, 'in_repair'))
    push.down = true
    assert.deepEqual(await worker(push).runOnce(), { delivered: 0, retried: 1, parked: 0 })
    assert.deepEqual(await worker(push).backlog(), {
      due: 0,
      waiting: 1,
      exhausted: 0,
      oldest_due_seconds: 0,
    })
    let e3 = await event(m3)
    assert.deepEqual([e3.attempts, e3.error, e3.delivered], [1, 'push_unavailable', null])
    assert.ok(Date.parse(e3.available) - Date.now() > (backoffSeconds(1) - 5) * 1000)
    assert.deepEqual(
      (await notes(m3)).map((n) => [n.channel, n.state]),
      [
        ['in_app', 'sent'],
        ['push', 'pending'],
      ],
    )
    assert.ok(
      (await mine(cust)).some((x) => x.milestone === m3),
      'the customer already sees it in the app',
    )
    assert.deepEqual(await worker(push).runOnce(), { delivered: 0, retried: 0, parked: 0 }) // not due yet
    await due(m3)
    assert.equal((await worker(push).runOnce()).retried, 1)
    e3 = await event(m3)
    assert.equal(e3.attempts, 2)
    assert.ok(Date.parse(e3.available) - Date.now() > (backoffSeconds(2) - 5) * 1000)
    assert.equal(backoffSeconds(2), 2 * backoffSeconds(1))
    push.down = false
    await due(m3)
    assert.equal((await worker(push).runOnce()).delivered, 1)
    assert.equal((await notes(m3))[1].state, 'sent')

    // A crash after the provider accepted: it is asked first, so the message is not sent twice
    const m4 = watch(await publish(J, 'qc_passed'))
    push.crashAfterAccept = true
    const before = push.sent.length
    assert.equal((await worker(push).runOnce()).retried, 1)
    assert.equal(push.sent.length, before + 1)
    assert.equal((await notes(m4))[1].state, 'pending')
    await due(m4)
    assert.equal((await worker(push).runOnce()).delivered, 1)
    assert.equal(push.sent.length, before + 1, 'not sent a second time')
    const n4 = await notes(m4)
    assert.equal(n4[1].state, 'sent')
    const key4 = `milestone:${m4}:${cust.id}:push:${d1}`
    assert.deepEqual(
      (
        await q.query(
          `select after_data from audit_event where target=$1 and action='notification_sent'`,
          [n4[1].id],
        )
      ).rows.map((a) => a.after_data),
      [{ references: [push.accepted.get(key4)] }],
    )

    // Tries run out: the event is parked with its reason, then a person replays it
    const m5 = watch(await publish(J, 'ready_for_return'))
    push.down = true
    for (let i = 1; i <= MAX_ATTEMPTS; i++) {
      await due(m5)
      const r = await worker(push).runOnce()
      assert.deepEqual([r.retried, r.parked], i < MAX_ATTEMPTS ? [1, 0] : [0, 1], 'try ' + i)
    }
    const e5 = await event(m5)
    assert.deepEqual([e5.attempts, e5.error, e5.delivered], [MAX_ATTEMPTS, 'push_unavailable', null])
    assert.deepEqual(
      (await notes(m5)).map((n) => [n.channel, n.state]),
      [
        ['in_app', 'sent'],
        ['push', 'failed'],
      ],
    )
    await due(m5)
    assert.deepEqual(await worker(push).runOnce(), { delivered: 0, retried: 0, parked: 0 }) // never taken again by itself
    assert.equal((await worker(push).backlog()).exhausted, 1)
    assert.deepEqual(
      (await worker(push).exhausted()).map((x) => [x.id, x.aggregate, x.error]),
      [[e5.id, m5, 'push_unavailable']],
    )
    assert.equal(await worker(push).replay(randomUUID()), false)
    push.down = false
    assert.equal(await worker(push).replay(e5.id), true)
    assert.equal((await notes(m5))[1].state, 'pending')
    assert.equal((await event(m5)).attempts, 0)
    assert.equal(await worker(push).replay(e5.id), false) // only an exhausted event can be replayed
    assert.equal((await worker(push).runOnce()).delivered, 1)
    assert.equal((await notes(m5))[1].state, 'sent')
    assert.deepEqual(await worker(push).exhausted(), [])
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where action='outbox_replay' and target=$1`,
          [e5.id],
        )
      ).rows[0].n,
      1,
    )

    // A destination the provider refuses for good is ended; when none is left the message is failed, not retried
    const bad = 'tok-bad-' + tag + '-xxxxxxxx'
    // A second destination needs a second login session: one session keeps one destination.
    const second = randomBytes(32).toString('base64url')
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d2',$3,now()+interval '1 hour')`,
      [randomUUID(), cust.p, tokenHash(second)],
    )
    const dBad = await device({ token: second }, bad)
    push.bad.add(bad)
    const m6 = watch(await publish(J, 'completed'))
    assert.equal((await worker(push).runOnce()).delivered, 1)
    assert.equal((await notes(m6))[1].state, 'sent')
    assert.ok(
      (await q.query('select revoked_at from push_device where id=$1', [dBad])).rows[0].revoked_at,
    )
    assert.ok(
      !(await q.query('select revoked_at from push_device where id=$1', [d1])).rows[0].revoked_at,
    )
    push.bad.add(t1)
    const J2 = await job(cust)
    const m7 = watch(await publish(J2, 'dispatched'))
    assert.equal((await worker(push).runOnce()).delivered, 1)
    assert.deepEqual(
      (await notes(m7)).map((n) => [n.channel, n.state]),
      [
        ['in_app', 'sent'],
        ['push', 'failed'],
      ],
    )
    assert.equal((await event(m7)).attempts, 1)
    assert.deepEqual(
      (
        await q.query(
          `select after_data from audit_event where target=$1 and action='notification_failed'`,
          [(await notes(m7))[1].id],
        )
      ).rows.map((a) => a.after_data),
      [{ reason: 'no_valid_device' }],
    )
    // With no destination left, a later event makes the in-app message only
    const m8 = watch(await publish(J2, 'arrived'))
    assert.equal((await worker(push).runOnce()).delivered, 1)
    assert.deepEqual(
      (await notes(m8)).map((n) => n.channel),
      ['in_app'],
    )

    // Events that cannot be delivered are parked with a reason; a job nobody owns has no one to tell
    const strayTopic = randomUUID(),
      strayMilestone = randomUUID()
    extra.push(strayTopic, strayMilestone)
    aggs.push(strayTopic, strayMilestone)
    for (const [topic, agg, dedupe] of [
      ['not.a.topic', strayTopic, 'stray:' + tag + ':1'],
      ['milestone.published', strayMilestone, 'stray:' + tag + ':2'],
    ])
      await q.query(
        `insert into outbox(id,topic,aggregate,revision,payload,dedupe,attempts,available) values($1,$2,$3,1,'{}',$4,0,now())`,
        [randomUUID(), topic, agg, dedupe],
      )
    const J3 = await job(null)
    const m9 = watch(await publish(J3, 'dispatched'))
    assert.deepEqual(await worker(push).runOnce(), { delivered: 1, retried: 0, parked: 2 })
    assert.deepEqual((await worker(push).exhausted()).map((x) => x.error).sort(), [
      'milestone_missing',
      'unknown_topic',
    ])
    assert.deepEqual(await notes(m9), [])
    assert.ok((await event(m9)).delivered)

    // Late work alone tells no one anything: only a published milestone ever reaches a customer
    const count = async () =>
      (await q.query('select count(*)::int n from notification where customer=$1', [cust.id])).rows[0].n
    const at = await count()
    await q.query(
      `insert into task(id,department,role,job,kind,target_type,target,state,due) values($1,$2,$3,$4,'k','job',$4,'queued',now()-interval '3 days')`,
      [randomUUID(), dept, roles[0], J],
    )
    assert.deepEqual(await worker(push).runOnce(), { delivered: 0, retried: 0, parked: 0 })
    assert.equal(await count(), at)

    // Two workers at once: every message is made exactly once
    const burst = []
    for (let i = 0; i < 6; i++) burst.push(watch(await publish(await job(cust), 'dispatched')))
    const [r1, r2] = await Promise.all([
      worker(new UnavailablePush()).runOnce(),
      worker(new UnavailablePush()).runOnce(),
    ])
    assert.equal(r1.delivered + r2.delivered, 6)
    for (const m of burst) assert.equal((await notes(m)).length, 1)
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const all = [...milestones, ...extra]
    await run(
      'delete from audit_event where target in (select id from notification where milestone=any($1))',
      [all],
    )
    await run(
      'delete from audit_event where target in (select id from outbox where aggregate=any($1))',
      [all],
    )
    await run('delete from notification where milestone=any($1)', [all])
    await run('delete from outbox where aggregate=any($1)', [all])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from audit_event where target=any($1)', [all])
    await run('delete from push_device where actor=any($1)', [made])
    await run('delete from milestone where id=any($1)', [all])
    await run('delete from task where department=$1', [dept])
    await run('delete from dedup where key=any($1)', [keys])
    if (app) await app.close().catch(() => {})
    await conns.close().catch(() => {})
    await run('delete from job where id=any($1)', [jobs])
    await run('delete from request where id=any($1)', [requests])
    await run('delete from vehicle where id=any($1)', [vehicles])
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
