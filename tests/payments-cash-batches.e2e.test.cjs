require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('cash batches: daily cash handed in and settled', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'rp' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    deptB = randomUUID(),
    policy = randomUUID(),
    made = [],
    assets = [],
    keys = [],
    roles = [],
    providers = [],
    L = {
      lookups: [],
      templates: [],
      services: [],
      vehicles: [],
      requests: [],
      jobs: [],
      items: [],
      works: [],
      holds: [],
      custody: [],
      subs: [],
      qcs: [],
      invoices: [],
      payments: [],
      tasks: [],
      owns: [],
      reps: [],
    }
  let app
  const pays = [],
    quotes = []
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
    L.lookups.push(id)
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
    const fin = await account('staff', [
        ['get_cash_batches', 'organization'],
        ['get_cash_batches_id', 'organization'],
        ['get_cash_batches_id_summary', 'organization'],
        ['post_cash_batches_id_settle', 'organization'],
      ]),
      finD = await account('staff', [['get_cash_batches', 'department']]),
      col1 = await account('staff', [
        ['post_cash_batches', 'own'],
        ['get_cash_batches', 'own'],
        ['get_cash_batches_id', 'own'],
        ['get_cash_batches_id_summary', 'own'],
        ['post_cash_batches_id_settle', 'organization'],
      ]),
      col2 = await account('staff', [
        ['post_cash_batches', 'own'],
        ['get_cash_batches_id_summary', 'own'],
      ]),
      nobody = await account('staff'),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/requests'
    const make = await lookup('make'),
      model = await lookup('model', make),
      category = await lookup('category')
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
    const newService = async () => {
      const svc = randomUUID(),
        [workflow, intake, qc] = L.templates
      L.services.push(svc)
      await q.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,true)`,
        [svc, 's' + svc.slice(0, 8), category, workflow, intake, qc, policy],
      )
      return svc
    }
    const vehicle = randomUUID()
    L.vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const job = async (o = {}) => {
      const req = randomUUID(),
        id = randomUUID()
      L.requests.push(req)
      L.jobs.push(id)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed')`,
        [req, 'R' + req.slice(0, 12), o.vehicle ?? vehicle],
      )
      let custody = null
      if (o.custody) {
        custody = randomUUID()
        L.custody.push(custody)
        await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),$3)`, [
          custody,
          o.vehicle ?? vehicle,
          o.custody,
        ])
      }
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,custody,state) values($1,$2,$3,$4,$5,$6,$7)`,
        [
          id,
          'J' + id.slice(0, 12),
          req,
          o.vehicle ?? vehicle,
          o.coordinator ?? ops.id,
          custody,
          o.state ?? 'active',
        ],
      )
      return { id, req }
    }
    let plates = 0
    const newVehicle = async () => {
      const id = randomUUID()
      L.vehicles.push(id)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4||$5)`,
        [id, make, model, tag, ++plates],
      )
      return id
    }
    const base = url.replace('/requests', '/cash-batches')
    const call = (path, u, o = {}) => (
      o.key && keys.push(o.key),
      fetch(base + path, {
        method: o.method ?? 'GET',
        headers: {
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(o.key ? { 'idempotency-key': o.key } : {}),
          ...(o.match ? { 'if-match': '"' + o.match + '"' } : {}),
        },
        body: o.body === undefined ? undefined : JSON.stringify(o.body),
      })
    )
    const post = (body, u, key = randomUUID()) => call('', u, { method: 'POST', body, key })
    const settle = (id, body, u, match, key = randomUUID()) =>
      call('/' + id + '/settle', u, { method: 'POST', body, key, match })
    const g = (r) => r.json()
    const code = async (r) => (await g(r)).code
    const J = await job({ coordinator: col1.id })
    const today = new Date().toISOString().slice(0, 10),
      yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10),
      tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10)
    const cash = async (receiver, amount, day, o = {}) => {
      const id = randomUUID()
      pays.push(id)
      await q.query(
        `insert into payment(id,request,job,method,amount,currency,payer,receiver,transaction_ref,proof,received,state)
 values($1,$2,$3,$4,$5,'EGP','cust',$6,$7,$8,($9::date+interval '10 hours')::timestamp at time zone 'UTC',$10)`,
        [
          id,
          J.req,
          J.id,
          o.method ?? 'cash',
          amount,
          receiver,
          o.tx ?? null,
          o.proof ?? null,
          day,
          o.state ?? 'pending',
        ],
      )
      return id
    }
    const A = await cash(col1.id, 1000, today),
      B = await cash(col1.id, 500, today),
      C = await cash(col1.id, 300, today),
      D = await cash(col1.id, 200, yesterday),
      E = await cash(col2.id, 2000, today),
      Rj = await cash(col1.id, 100, today, { state: 'rejected' })
    const proof = randomUUID()
    assets.push(proof)
    await q.query(
      `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/jpeg',10,'x','clean')`,
      [proof, fin.p, 'ek/' + proof],
    )
    const Ip = await cash(col1.id, 100, today, { method: 'instapay', tx: 'tx' + tag, proof })
    const mine = []

    // Access
    assert.equal((await post({}, null)).status, 401)
    for (const u of [nobody, cust]) {
      assert.equal((await call('', u)).status, 403)
      assert.equal((await post({ day: today, receipts: [A], actual: 1 }, u)).status, 403)
      assert.equal((await call('/' + randomUUID(), u)).status, 403)
      assert.equal((await call('/' + randomUUID() + '/summary', u)).status, 403)
      assert.equal((await settle(randomUUID(), { decision: 'settle' }, u, 1)).status, 403)
    }
    // Bad input
    const ok = { day: today, receipts: [A], actual: 1000 }
    for (const b of [
      {},
      { ...ok, day: '2026-13-01' },
      { ...ok, day: 'today' },
      { ...ok, receipts: [] },
      { ...ok, receipts: ['x'] },
      { ...ok, receipts: [A, A] },
      { ...ok, actual: 1.5 },
      { ...ok, actual: -1 },
      { ...ok, actual: '5' },
      { ...ok, reason: '' },
      { ...ok, extra: 1 },
    ])
      assert.equal((await post(b, col1)).status, 400, JSON.stringify(b))
    assert.equal((await call('', col1, { method: 'POST', body: ok })).status, 400)
    // Refusals
    const refuse = async (b, status, c, u = col1) => {
      const r = await post(b, u)
      assert.equal(r.status, status, JSON.stringify(b))
      assert.equal(await code(r), c)
    }
    await refuse({ ...ok, day: tomorrow }, 422, 'INVALID_DAY')
    await refuse({ ...ok, receipts: [A, E] }, 422, 'RECEIPT_UNUSABLE') // someone else's cash
    await refuse({ ...ok, receipts: [A, D] }, 422, 'RECEIPT_UNUSABLE') // another day
    await refuse({ ...ok, receipts: [Rj] }, 422, 'RECEIPT_UNUSABLE') // rejected
    await refuse({ ...ok, receipts: [Ip] }, 422, 'RECEIPT_UNUSABLE') // transfer, not cash
    await refuse({ ...ok, receipts: [randomUUID()] }, 422, 'RECEIPT_UNUSABLE')
    await refuse({ ...ok, receipts: [A, B], actual: 1400 }, 422, 'REASON_REQUIRED')
    await refuse({ ...ok, receipts: [A, B], actual: 1600 }, 422, 'REASON_REQUIRED')
    assert.equal(
      (await q.query('select count(*)::int n from cash_batch where agent=$1', [col1.id])).rows[0].n,
      0,
    )

    // Create a short batch
    const key = randomUUID()
    const body1 = { day: today, receipts: [A, B], actual: 1400, reason: 'Short by 100' }
    const c1 = await post(body1, col1, key)
    assert.equal(c1.status, 200)
    assert.equal(c1.headers.get('etag'), '"1"')
    const r1 = await g(c1)
    assert.deepEqual([r1.version, r1.state], [1, 'submitted'])
    assert.deepEqual([...r1.related].sort(), [A, B].sort())
    const b1 = r1.id
    mine.push(b1)
    // Same key, same body replays; same key, different body conflicts
    assert.equal((await g(await post(body1, col1, key))).id, b1)
    const cf = await post({ ...body1, actual: 1300 }, col1, key)
    assert.deepEqual([cf.status, await code(cf)], [409, 'IDEMPOTENCY_CONFLICT'])
    // One batch a day, and a receipt goes in one batch only
    await refuse({ day: today, receipts: [C], actual: 300 }, 409, 'ALREADY_SUBMITTED')
    await refuse({ day: today, receipts: [A], actual: 1000 }, 422, 'RECEIPT_UNUSABLE')
    const e1 = await post({ day: yesterday, receipts: [D], actual: 200 }, col1)
    assert.equal(e1.status, 200)
    const b0 = (await g(e1)).id
    mine.push(b0)
    await refuse({ day: yesterday, receipts: [D], actual: 200 }, 422, 'RECEIPT_UNUSABLE')
    const b2 = (await g(await post({ day: today, receipts: [E], actual: 2000 }, col2))).id
    mine.push(b2)
    assert.equal(
      (await q.query('select count(*)::int n from cash_entry where batch=$1', [b1])).rows[0].n,
      2,
    )
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where target=$1 and action='cash_batch_submit'`,
          [b1],
        )
      ).rows[0].n,
      1,
    )

    // Read
    const rd = await call('/' + b1, fin)
    assert.equal(rd.headers.get('etag'), '"1"')
    const one = await g(rd)
    assert.deepEqual(
      [one.agent, one.day, one.expected, one.actual, one.variance, one.reason, one.state, one.reviewer],
      [col1.id, today, 1500, 1400, -100, 'Short by 100', 'submitted', undefined],
    )
    assert.ok(one.created_at && one.updated_at)
    const two = await g(await call('/' + b2, fin))
    assert.deepEqual([two.expected, two.actual, two.variance, two.reason], [2000, 2000, 0, undefined])
    assert.equal((await call('/' + b1, col1)).status, 200) // the agent reads their own
    assert.equal((await call('/' + b1, col2)).status, 403) // col2 has no read grant
    assert.equal((await call('/' + randomUUID(), fin)).status, 404)
    assert.equal((await call('/nope', fin)).status, 400)
    assert.equal((await call('/' + b1, null)).status, 401)

    // Summary: the agent sees only their own
    const sm = await call('/' + b1 + '/summary', col1)
    assert.equal(sm.status, 200)
    assert.deepEqual(await g(sm), { id: b1, day: today, state: 'submitted' })
    assert.equal((await call('/' + b1 + '/summary', col2)).status, 404)
    assert.equal((await call('/' + b1 + '/summary', fin)).status, 200)
    assert.equal((await call('/nope/summary', col1)).status, 400)
    assert.equal((await call('/' + randomUUID() + '/summary', col1)).status, 404)

    // List (other tests share the database, so only our own rows are compared)
    const ids = async (qs, u = fin) => {
      const r = await call(qs, u)
      assert.equal(r.status, 200, qs)
      return (await g(r)).items
        .map((x) => x.id)
        .filter((x) => mine.includes(x))
        .sort()
    }
    assert.equal((await call('', null)).status, 401)
    for (const qs of [
      '?limit=0',
      '?agent=x',
      '?reviewer=1',
      '?state=open',
      '?x=1',
      '?cursor=zz',
      '?updated_after=x',
    ])
      assert.equal((await call(qs, fin)).status, 400, qs)
    assert.equal((await call('', fin)).headers.get('cache-control'), 'no-store')
    assert.deepEqual(await ids(''), [...mine].sort())
    assert.deepEqual(await ids('?agent=' + col1.id), [b0, b1].sort())
    assert.deepEqual(await ids('?agent=' + col2.id), [b2])
    assert.deepEqual(await ids('?agent=' + col1.id + '&state=submitted'), [b0, b1].sort())
    assert.deepEqual(await ids('?agent=' + col1.id + '&state=settled'), [])
    assert.deepEqual(await ids('?reviewer=' + fin.id + '&agent=' + col1.id), [])
    // A department reader reaches the batches of colleagues; an own-scope reader only their own
    assert.deepEqual(await ids('', finD), [...mine].sort())
    assert.deepEqual(await ids('', col1), [b0, b1].sort())
    // Paging
    const p1 = await g(await call('?agent=' + col1.id + '&limit=1', fin))
    assert.equal(p1.items.length, 1)
    assert.ok(p1.next_cursor)
    const p2 = await g(await call('?agent=' + col1.id + '&limit=1&cursor=' + p1.next_cursor, fin))
    assert.deepEqual([p2.items.length, p2.next_cursor], [1, undefined])
    assert.deepEqual([p1.items[0].id, p2.items[0].id].sort(), [b0, b1].sort())
    assert.equal((await call('?agent=' + col2.id + '&cursor=' + p1.next_cursor, fin)).status, 400)

    // Settling
    const settleRefuse = async (id, b, status, c, u, match) => {
      const r = await settle(id, b, u, match)
      assert.equal(r.status, status, JSON.stringify(b))
      assert.equal(await code(r), c)
    }
    for (const b of [
      {},
      { decision: 'x' },
      { decision: 'dispute' },
      { decision: 'settle', reason: '' },
      { decision: 'settle', x: 1 },
    ])
      assert.equal((await settle(b1, b, fin, 1)).status, 400, JSON.stringify(b))
    assert.equal(
      (await call('/' + b1 + '/settle', fin, { method: 'POST', body: { decision: 'settle' }, key: 'k' }))
        .status,
      400,
    )
    assert.equal(
      (await call('/' + b1 + '/settle', fin, { method: 'POST', body: { decision: 'settle' }, match: 1 }))
        .status,
      400,
    )
    await settleRefuse(randomUUID(), { decision: 'settle' }, 404, 'NOT_FOUND', fin, 1)
    await settleRefuse(b1, { decision: 'settle' }, 412, 'STALE_VERSION', fin, 7)
    await settleRefuse(b1, { decision: 'settle' }, 403, 'SELF_SETTLE', col1, 1)
    // Dispute, then settle
    const dk = randomUUID()
    const d = await settle(b1, { decision: 'dispute', reason: 'Count again' }, fin, 1, dk)
    assert.equal(d.status, 200)
    assert.equal(d.headers.get('etag'), '"2"')
    assert.deepEqual(
      [
        (await g(d)).state,
        (await g(await settle(b1, { decision: 'dispute', reason: 'Count again' }, fin, 1, dk))).version,
      ],
      ['disputed', 2],
    )
    const dd = await g(await call('/' + b1, fin))
    assert.deepEqual(
      [dd.state, dd.version, dd.reviewer, dd.reason],
      ['disputed', 2, fin.id, 'Count again'],
    )
    assert.deepEqual(await ids('?state=disputed&reviewer=' + fin.id), [b1])
    await settleRefuse(b1, { decision: 'settle' }, 412, 'STALE_VERSION', fin, 1)
    const s = await settle(b1, { decision: 'settle', reason: 'Recounted' }, fin, 2)
    assert.equal(s.status, 200)
    const sj = await g(s)
    assert.deepEqual([sj.state, sj.version], ['settled', 3])
    assert.equal((await g(await call('/' + b1 + '/summary', col1))).state, 'settled')
    await settleRefuse(b1, { decision: 'settle' }, 409, 'ALREADY_SETTLED', fin, 3)
    await settleRefuse(b1, { decision: 'dispute', reason: 'x' }, 409, 'ALREADY_SETTLED', fin, 3)
    // A batch with no variance settles directly
    assert.equal((await settle(b2, { decision: 'settle' }, fin, 1)).status, 200)
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where target=$1 and action like 'cash_batch_%'`,
          [b1],
        )
      ).rows[0].n,
      3,
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from cash_entry where payment=any($1)', [pays])
    await run('delete from cash_batch where agent in (select id from staff where actor=any($1))', [made])
    await run('delete from allocation where payment=any($1)', [pays])
    await run('delete from invoice_line where invoice in (select id from invoice where job=any($1))', [
      L.jobs,
    ])
    await run('delete from invoice where job=any($1)', [L.jobs])
    await run(
      'delete from fee_component where offer in (select id from fee_offer where request in (select request from job where id=any($1)))',
      [L.jobs],
    )
    await run('delete from fee_offer where request in (select request from job where id=any($1))', [
      L.jobs,
    ])
    await run('delete from quotation where id=any($1)', [quotes])
    const adj = `(select id from adjustment where payment=any($1) or invoice in (select id from invoice where job=any($2)))`
    await run(`delete from approval where target in ${adj}`, [pays, L.jobs])
    await run(`delete from attachment where target in ${adj}`, [pays, L.jobs])
    await run(`delete from adjustment where id in ${adj}`, [pays, L.jobs])
    await run('delete from payment where id=any($1)', [pays])
    await run('delete from task where job=any($1)', [L.jobs])
    await run('delete from release_exception where report=any($1)', [L.qcs])
    await run('delete from work_order where failed_qc=any($1)', [L.qcs])
    await run('delete from qc_item where report=any($1)', [L.qcs])
    await run('delete from question where template=any($1)', [L.templates])
    await run('delete from release_exception where report=any($1)', [L.qcs])
    await run('delete from invoice where job=any($1)', [L.jobs])
    await run('delete from payment where job=any($1)', [L.jobs])
    await run('delete from job_hold where job=any($1)', [L.jobs])
    await run('delete from attachment where target in (select id from qc_report where work=any($1))', [
      L.works,
    ])
    await run('delete from qc_item where report in (select id from qc_report where work=any($1))', [
      L.works,
    ])
    await run('delete from qc_report where work=any($1)', [L.works])
    await run('delete from repair_log where work=any($1)', [L.works])
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from diagnosis where work=any($1)', [L.works])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from task where id=any($1)', [L.tasks])
    await run(`delete from signature where handover in (select id from handover where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from tracking where vehicle=any($1)', [L.vehicles])
    await run('delete from location_authority where vehicle=any($1)', [L.vehicles])
    await run(`delete from attachment where target in (select id from handover where job in ${jobs})`, [
      L.vehicles,
    ])
    await run(`delete from handover where job in ${jobs}`, [L.vehicles])
    await run('delete from exception_record where reason=$1', ['ex' + tag])
    await run('delete from asset where id=any($1)', [assets])
    await run(`delete from dispatch where job in ${jobs}`, [L.vehicles])
    await run('delete from team_member where staff in (select id from staff where actor=any($1))', [
      made,
    ])
    await run('delete from shift where staff in (select id from staff where actor=any($1))', [made])
    await run('delete from fleet_unit where plate like $1', ['pl%' + tag + 'n%'])
    await run('delete from team where name like $1', ['tm' + tag + '%'])
    await run('delete from appointment where request=any($1)', [L.requests])
    await run('delete from audit_event where target in (select id from request where vehicle=any($1))', [
      L.vehicles,
    ])
    await run('delete from triage where request in (select id from request where vehicle=any($1))', [
      L.vehicles,
    ])
    await run(
      'delete from request_item where request in (select id from request where vehicle=any($1))',
      [L.vehicles],
    )
    await run('delete from representative where id=any($1)', [L.reps])
    await run('delete from ownership where id=any($1)', [L.owns])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from quotation where id=any($1)', [L.quotes])
    await run('delete from submission where id=any($1)', [L.subs])
    await run('delete from work_order where id=any($1)', [L.works])
    await run('delete from request_item where id=any($1)', [L.items])
    await run('delete from submission where id=any($1)', [L.subs])
    await run('delete from department where id=$1', [deptB])
    await run('delete from job where id=any($1)', [L.jobs])
    await run('delete from custody where id=any($1)', [L.custody])
    await run('delete from request where vehicle=any($1)', [L.vehicles])
    await run('delete from district where code like $1', ['dc' + tag + '%'])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from service where id=any($1)', [L.services])
    await run('delete from question where template=any($1)', [L.templates])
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
    await run('delete from provider where id=any($1)', [providers])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
