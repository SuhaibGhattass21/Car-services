require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('support cases: open, assess, resolve, close and customer view', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'sc' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    roles = [],
    keys = [],
    jobs = [],
    requests = [],
    vehicles = [],
    lookups = [],
    assets = [],
    owns = []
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
    const OPS = [
      'get_support_cases',
      'get_support_cases_id',
      'post_support_cases',
      'post_support_cases_id_assess',
      'post_support_cases_id_resolve',
      'post_support_cases_id_close',
    ]
    const cs = await account(
        'staff',
        OPS.map((o) => [o, 'organization']),
      ),
      lim = await account(
        'staff',
        OPS.map((o) => [o, 'assigned']),
      ),
      nobody = await account('staff'),
      custA = await account('customer'),
      custB = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const make = await lookup('make'),
      model = await lookup('model', make)
    const newVehicle = async (n) => {
      const id = randomUUID()
      vehicles.push(id)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4||$5)`,
        [id, make, model, tag, n],
      )
      return id
    }
    const V = await newVehicle(1),
      VX = await newVehicle(2)
    const job = async (creator, vehicle, closedDays, state = 'closed', owner = null) => {
      const req = randomUUID(),
        id = randomUUID()
      requests.push(req)
      jobs.push(id)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state,creator)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed',$4)`,
        [req, 'R' + req.slice(0, 12), vehicle, creator.p],
      )
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,state,owner,closed_at)
 values($1,$2,$3,$4,$5,$6,$7,case when $8::int IS NULL then NULL else now()-($8::int*interval '1 day') end)`,
        [id, 'J' + id.slice(0, 12), req, vehicle, cs.id, state, owner ?? creator.id, closedDays],
      )
      return id
    }
    const J1 = await job(custA, V, 3),
      J2 = await job(custA, V, 30),
      J3 = await job(custB, VX, 3),
      J4 = await job(custA, V, null, 'active', custA.id)
    const call = (path, u, o = {}) => {
      const key = o.key ?? (o.method === 'POST' ? randomUUID() : null)
      if (key) keys.push(key)
      return fetch(root + '/support-cases' + path, {
        method: o.method ?? 'GET',
        headers: {
          ...(o.body ? { 'content-type': 'application/json' } : {}),
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(key && o.key !== '' ? { 'idempotency-key': key } : {}),
          ...(o.match ? { 'if-match': '"' + o.match + '"' } : {}),
        },
        body: o.body ? JSON.stringify(o.body) : undefined,
      })
    }
    const open = (body, u = cs, key) => call('', u, { method: 'POST', body, key })
    const act = (id, what, body, match, u = cs, key) =>
      call('/' + id + '/' + what, u, { method: 'POST', body, match, key })
    const refused = async (r, status, c) => {
      assert.equal(r.status, status, c)
      assert.equal((await r.json()).code, c)
    }
    const row = async (id) => (await q.query('select * from support_case where id=$1', [id])).rows[0]

    // Opening: access and input
    assert.equal((await open({ kind: 'complaint', summary: 's', job: J1 }, null)).status, 401)
    assert.equal((await open({ kind: 'complaint', summary: 's', job: J1 }, nobody)).status, 403)
    for (const bad of [
      {},
      { kind: 'x', summary: 's', job: J1 },
      { kind: 'complaint', job: J1 },
      { kind: 'complaint', summary: ' ', job: J1 },
      { kind: 'complaint', summary: 's', job: 'no' },
      { kind: 'complaint', summary: 's', job: J1, extra: 1 },
      { kind: 'complaint', summary: 's', job: J1, evidence: [randomUUID(), 'no'] },
    ])
      assert.equal((await open(bad, custA)).status, 400, JSON.stringify(bad))
    assert.equal((await open({ kind: 'complaint', summary: 's', job: J1 }, custA, '')).status, 400)

    // A customer opens a case about their own job; a recurrence inside the period is flagged
    const good = await (async () => {
      const id = randomUUID(),
        key = randomBytes(8).toString('hex')
      assets.push(id)
      await q.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/png',10,'c','clean')`,
        [id, custA.p, 'k-' + key + tag],
      )
      return id
    })()
    const k1 = randomUUID()
    const r1 = await open(
      { kind: 'complaint', summary: 'Squeal is back', job: J1, evidence: [good] },
      custA,
      k1,
    )
    assert.equal(r1.status, 201)
    const c1 = await r1.json()
    assert.equal(c1.state, 'open')
    const d1 = await row(c1.id)
    assert.equal(d1.customer, custA.id)
    assert.equal(d1.job, J1)
    assert.equal(d1.vehicle, V)
    assert.equal(d1.priority, true)
    assert.match(d1.ref, /^SC-/)
    assert.equal(
      (
        await q.query(`select count(*)::int n from attachment where target=$1 and asset=$2`, [
          c1.id,
          good,
        ])
      ).rows[0].n,
      1,
    )
    assert.equal(
      (
        await (
          await open(
            { kind: 'complaint', summary: 'Squeal is back', job: J1, evidence: [good] },
            custA,
            k1,
          )
        ).json()
      ).id,
      c1.id,
    )
    // Refused: other people's jobs, other customers, unusable evidence, mismatches
    await refused(await open({ kind: 'complaint', summary: 's', job: J3 }, custA), 404, 'NOT_FOUND')
    assert.equal(
      (await open({ kind: 'complaint', summary: 's', job: J1, customer: custB.id }, custA)).status,
      422,
    )
    await refused(
      await open({ kind: 'complaint', summary: 's', job: J1, evidence: [randomUUID()] }, custA),
      422,
      'INVALID_ASSET',
    )
    await refused(
      await open({ kind: 'complaint', summary: 's', job: J1, vehicle: VX }, cs),
      422,
      'SUBJECT_MISMATCH',
    )
    await refused(
      await open({ kind: 'complaint', summary: 's', job: J1, customer: custB.id }, cs),
      422,
      'SUBJECT_MISMATCH',
    )
    await refused(await open({ kind: 'complaint', summary: 's' }, cs), 422, 'NO_SUBJECT')
    assert.equal((await open({ kind: 'complaint', summary: 's', job: J1 }, lim)).status, 404) // outside reach
    // Staff open a case; outside the period it is not priority
    const c2 = await (await open({ kind: 'warranty', summary: 'Late report', job: J2 })).json()
    assert.equal((await row(c2.id)).priority, false)
    assert.equal((await row(c2.id)).customer, custA.id)
    // Deletion: one open request per customer
    const c3 = await (await open({ kind: 'deletion', summary: 'Remove me', customer: custA.id })).json()
    await refused(
      await open({ kind: 'deletion', summary: 'again', customer: custA.id }),
      409,
      'DELETION_PENDING',
    )

    // Reading
    const rd = await call('/' + c1.id, cs)
    assert.equal(rd.status, 200)
    assert.equal((await rd.json()).summary, 'Squeal is back')
    assert.equal(rd.headers.get('etag'), '"1"')
    assert.equal((await call('/' + c1.id, lim)).status, 404)
    assert.equal((await call('/' + c1.id, nobody)).status, 403)
    assert.equal((await call('/' + c1.id, custA)).status, 403)
    assert.equal((await call('/nope', cs)).status, 400)
    const list = await (await call('?job=' + J1 + '&state=open', cs)).json()
    assert.deepEqual(
      list.items.map((x) => x.id),
      [c1.id],
    )
    assert.equal((await (await call('?job=' + J1, lim)).json()).items.length, 0)
    assert.equal((await call('?state=nope', cs)).status, 400)

    // The customer sees only the public outcome of their own case
    const cv = await call('/' + c1.id + '/customer-view', custA)
    assert.equal(cv.status, 200)
    const cvb = await cv.json()
    assert.deepEqual(Object.keys(cvb).sort(), ['id', 'kind', 'opened', 'ref', 'state'])
    assert.equal((await call('/' + c1.id + '/customer-view', custB)).status, 404)
    assert.equal((await call('/' + c1.id + '/customer-view', cs)).status, 403)

    // Assess: confirms recurrence against the original job and moves the case under review
    const a = { original_job: J1, recurring: true, notes: 'Same pads, same noise' }
    assert.equal((await act(c1.id, 'assess', a, null)).status, 400)
    assert.equal((await act(c1.id, 'assess', { ...a, recurring: 'yes' }, 1)).status, 400)
    assert.equal((await act(c1.id, 'assess', a, 1, nobody)).status, 403)
    await refused(await act(c1.id, 'assess', a, 9), 412, 'STALE_VERSION')
    await refused(await act(c1.id, 'assess', { ...a, original_job: J3 }, 1), 422, 'SUBJECT_MISMATCH')
    await refused(await resolveTry(c1.id, 1), 409, 'NOT_IN_REVIEW')
    const as = await act(c1.id, 'assess', a, 1)
    assert.equal(as.status, 200)
    assert.equal((await as.json()).state, 'review')
    const d1b = await row(c1.id)
    assert.equal(d1b.state, 'review')
    assert.equal(d1b.owner, cs.id)
    assert.equal(d1b.priority, true)
    await refused(await act(c1.id, 'assess', a, 2), 409, 'NOT_OPEN')
    // Recurrence outside the period is not priority, and no warranty is granted
    await act(c2.id, 'assess', { original_job: J2, recurring: true, notes: 'n' }, 1)
    assert.equal((await row(c2.id)).priority, false)
    assert.equal(
      (await q.query('select count(*)::int n from claim where support=$1', [c2.id])).rows[0].n,
      0,
    )

    function resolveTry(id, v, text = 'Replaced pads under goodwill review') {
      return act(id, 'resolve', { resolution: text }, v)
    }
    // Resolve
    assert.equal((await act(c1.id, 'resolve', {}, 2)).status, 400)
    await refused(await resolveTry(c1.id, 1), 412, 'STALE_VERSION')
    const rs = await resolveTry(c1.id, 2)
    assert.equal(rs.status, 200)
    assert.equal((await row(c1.id)).state, 'resolved')
    assert.equal((await row(c1.id)).resolution, 'Replaced pads under goodwill review')
    // Dependencies: deletion waits for open work, ownership needs a verified record
    await act(c3.id, 'assess', { original_job: J1, recurring: false, notes: 'n' }, 1)
    await refused(await resolveTry(c3.id, 2), 409, 'OPEN_WORK')
    await q.query(`update job set state='closed' where id=$1`, [J4])
    assert.equal((await resolveTry(c3.id, 2)).status, 200)
    const c4 = await (
      await open({ kind: 'ownership', summary: 'Sold the car', customer: custA.id, vehicle: V })
    ).json()
    await act(c4.id, 'assess', { original_job: J1, recurring: false, notes: 'n' }, 1)
    await refused(await resolveTry(c4.id, 2), 409, 'OWNERSHIP_UNVERIFIED')
    const own = randomUUID()
    owns.push(own)
    await q.query(
      `insert into ownership(id,customer,vehicle,starts,declaration,verified_by) values($1,$2,$3,now()-interval '1 year',now()-interval '1 year',$4)`,
      [own, custA.id, V, cs.id],
    )
    assert.equal((await resolveTry(c4.id, 2)).status, 200)

    // Close: a resolved case and a recorded outbound contact
    await refused(await act(c2.id, 'close', { outcome: 'x' }, 2), 409, 'NOT_RESOLVED')
    assert.equal((await act(c1.id, 'close', {}, 3)).status, 400)
    assert.equal((await act(c1.id, 'close', { outcome: 'x' }, 3, nobody)).status, 403)
    await refused(
      await act(c1.id, 'close', { outcome: 'We replaced the pads.' }, 3),
      409,
      'NO_COMMUNICATION',
    )
    await q.query(
      `insert into interaction(id,customer,job,agent,channel,direction,occurred,summary,outcome,visibility)
 values($1,$2,$3,$4,'phone','outbound',now(),'Told customer','Informed','team')`,
      [randomUUID(), custA.id, J1, cs.id],
    )
    const ck = randomUUID()
    const cl = await act(c1.id, 'close', { outcome: 'We replaced the pads.' }, 3, cs, ck)
    assert.equal(cl.status, 200)
    assert.equal((await cl.json()).state, 'closed')
    assert.equal(
      (await (await act(c1.id, 'close', { outcome: 'We replaced the pads.' }, 3, cs, ck)).json())
        .version,
      4,
    )
    const done = await (await call('/' + c1.id + '/customer-view', custA)).json()
    assert.equal(done.state, 'closed')
    assert.equal(done.message, 'We replaced the pads.')
    assert.ok(!JSON.stringify(done).includes('goodwill')) // the internal resolution stays internal
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const cases = `(select id from support_case where job=any($1) or customer in (select id from customer where actor=any($2)))`
    await run(`delete from audit_event where target in ${cases}`, [jobs, made])
    await run(`delete from attachment where target in ${cases}`, [jobs, made])
    await run(`delete from claim where support in ${cases}`, [jobs, made])
    await run(`delete from support_case where id in ${cases}`, [jobs, made])
    await run(
      'delete from interaction where customer in (select id from customer where actor=any($1))',
      [made],
    )
    await run('delete from ownership where id=any($1)', [owns])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from asset where id=any($1)', [assets])
    await run('delete from dedup where key=any($1)', [keys])
    if (app) await app.close().catch(() => {})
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
