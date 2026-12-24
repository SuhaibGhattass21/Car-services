require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('expenses: record, dispute, approve and void incurred costs', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'fx' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    roles = [],
    keys = [],
    jobs = [],
    requests = [],
    vehicles = [],
    lookups = [],
    providers = [],
    assets = [],
    purchases = []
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
    const FIN = ['get_expenses', 'get_expenses_id', 'post_expenses', 'post_expenses_id_dispute'],
      MGR = ['get_expenses', 'get_expenses_id', 'post_expenses_id_approve', 'post_expenses_id_void']
    const fin = await account(
        'staff',
        FIN.map((o) => [o, 'organization']),
      ),
      mgr = await account(
        'staff',
        MGR.map((o) => [o, 'organization']),
      ),
      lim = await account(
        'staff',
        FIN.map((o) => [o, 'assigned']),
      ),
      nobody = await account('staff'),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const make = await lookup('make'),
      model = await lookup('model', make)
    const cat = await lookup('expense_category'),
      wrongCat = await lookup('make')
    const vehicle = randomUUID()
    vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const job = async (coordinator) => {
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
        `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,'active')`,
        [id, 'J' + id.slice(0, 12), req, vehicle, coordinator],
      )
      return id
    }
    const J = await job(fin.id),
      J2 = await job(fin.id),
      JL = await job(lim.id)
    const provider = async (active = true) => {
      const id = randomUUID()
      providers.push(id)
      await q.query(
        `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'P','workshop',false,'+201000000009','a','[]','[]',$2)`,
        [id, active],
      )
      return id
    }
    const P = await provider(),
      PX = await provider(false)
    const asset = async (owner, state = 'clean') => {
      const id = randomUUID()
      assets.push(id)
      await q.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'application/pdf',10,'c',$4)`,
        [id, owner, 'k-' + id + tag, state],
      )
      return id
    }
    const A1 = await asset(fin.p),
      A2 = await asset(fin.p),
      dirty = await asset(fin.p, 'quarantined'),
      foreign = await asset(cust.p)
    const purchase = async (kind, j, prov) => {
      const id = randomUUID()
      purchases.push(id)
      await q.query(
        `insert into purchase(id,ref,kind,job,department,provider,location,terms,total,revision,state)
 values($1,$2,$3,$4,$5,$6,'l','t',100,0,'approved')`,
        [id, 'PO' + id.slice(0, 12), kind, j, kind === 'internal' ? dept : null, prov],
      )
      return id
    }
    const PU = await purchase('job', J, P),
      PI = await purchase('internal', null, P)

    const call = (path, u, o = {}) => {
      const key = o.key ?? (o.method === 'POST' ? randomUUID() : null)
      if (key) keys.push(key)
      return fetch(root + '/expenses' + path, {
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
    const create = (body, u = fin, key) => call('', u, { method: 'POST', body, key })
    const act = (id, what, body, match, u = mgr) =>
      call('/' + id + '/' + what, u, { method: 'POST', body, match })
    const refused = async (r, status, c) => {
      assert.equal(r.status, status, c)
      assert.equal((await r.json()).code, c)
    }
    const when = new Date(Date.now() - 86400000).toISOString()
    const base = {
      job: J,
      provider: P,
      payee: 'Fast Workshop',
      category: cat,
      amount: 15000,
      incurred: when,
    }

    // Access and input
    assert.equal((await create(base, null)).status, 401)
    assert.equal((await create(base, nobody)).status, 403)
    assert.equal((await create(base, cust)).status, 403)
    assert.equal((await create(base, mgr)).status, 403)
    for (const bad of [
      {},
      { ...base, payee: ' ' },
      { ...base, amount: 0 },
      { ...base, amount: 1.5 },
      { ...base, amount: '5' },
      { ...base, category: 'no' },
      { ...base, incurred: '2026-01-01' },
      { ...base, due: new Date(Date.now() - 2 * 86400000).toISOString() },
      { ...base, extra: 1 },
      { ...base, job: 'no' },
    ])
      assert.equal((await create(bad)).status, 400, JSON.stringify(bad))
    assert.equal((await create(base, fin, '')).status, 400)
    // References and attribution
    await refused(await create({ ...base, job: randomUUID() }), 404, 'NOT_FOUND')
    await refused(await create({ ...base, purchase: randomUUID() }), 404, 'NOT_FOUND')
    assert.equal((await create({ ...base, job: JL }, fin)).status, 201) // organization scope reaches every job
    assert.equal((await create(base, lim)).status, 404) // an assigned scope reaches only its own jobs
    await refused(await create({ ...base, category: wrongCat }), 422, 'INVALID_CATEGORY')
    await refused(await create({ ...base, category: randomUUID() }), 422, 'INVALID_CATEGORY')
    await refused(
      await create({ ...base, incurred: new Date(Date.now() + 86400000).toISOString() }),
      422,
      'INCURRED_IN_FUTURE',
    )
    await refused(await create({ ...base, provider: PX }), 422, 'INVALID_PROVIDER')
    await refused(await create({ ...base, evidence: dirty }), 422, 'INVALID_ASSET')
    await refused(await create({ ...base, evidence: foreign }), 422, 'INVALID_ASSET')
    await refused(await create({ ...base, purchase: PI, job: J }), 422, 'INTERNAL_PURCHASE')
    await refused(await create({ ...base, purchase: PU, job: J2 }), 422, 'ATTRIBUTION_MISMATCH')

    // A job cost follows its purchase; an internal purchase stays an operating expense
    const k = randomUUID()
    const r1 = await create(
      {
        purchase: PU,
        payee: 'Fast Workshop',
        category: cat,
        amount: 15000,
        incurred: when,
        document: 'INV-77',
        evidence: A1,
      },
      fin,
      k,
    )
    assert.equal(r1.status, 201)
    const e1 = await r1.json()
    assert.equal(e1.state, 'draft')
    const row = (await q.query('select * from expense where id=$1', [e1.id])).rows[0]
    assert.deepEqual([row.job, row.purchase, row.provider, Number(row.amount)], [J, PU, P, 15000])
    assert.equal(
      (
        await (
          await create(
            {
              purchase: PU,
              payee: 'Fast Workshop',
              category: cat,
              amount: 15000,
              incurred: when,
              document: 'INV-77',
              evidence: A1,
            },
            fin,
            k,
          )
        ).json()
      ).id,
      e1.id,
    )
    await refused(await create({ ...base, document: 'INV-77', evidence: A2 }), 409, 'DUPLICATE_EXPENSE')
    const ei = await (
      await create({ purchase: PI, payee: 'Tool Shop', category: cat, amount: 900, incurred: when })
    ).json()
    const irow = (await q.query('select job,purchase from expense where id=$1', [ei.id])).rows[0]
    assert.deepEqual([irow.job, irow.purchase], [null, PI])

    // Reading
    const rd = await call('/' + e1.id, fin)
    assert.equal(rd.status, 200)
    const b = await rd.json()
    assert.equal(b.amount, 15000)
    assert.equal(b.document, 'INV-77')
    assert.equal(rd.headers.get('etag'), '"1"')
    assert.equal((await call('/' + e1.id, lim)).status, 404)
    assert.equal((await call('/' + e1.id, nobody)).status, 403)
    assert.equal((await call('/' + e1.id, cust)).status, 403)
    assert.equal((await call('/nope', fin)).status, 400)
    assert.deepEqual(
      (await (await call('?purchase=' + PU, fin)).json()).items.map((x) => x.id),
      [e1.id],
    )
    assert.equal((await (await call('?job=' + J, lim)).json()).items.length, 0)
    assert.equal((await call('?state=nope', fin)).status, 400)
    assert.equal((await call('?bogus=1', fin)).status, 400)

    // Approve: a manager, with proof, once
    assert.equal((await act(e1.id, 'approve', undefined, 1, fin)).status, 403)
    assert.equal((await act(e1.id, 'approve', undefined, null)).status, 400)
    await refused(await act(e1.id, 'approve', undefined, 9), 412, 'STALE_VERSION')
    const noProof = await (await create({ ...base, document: 'INV-78' })).json()
    await refused(await act(noProof.id, 'approve', undefined, 1), 409, 'NO_EVIDENCE')
    const ok = await act(e1.id, 'approve', undefined, 1)
    assert.equal(ok.status, 200)
    assert.deepEqual([(await ok.json()).state, (await row2(e1.id)).state], ['approved', 'approved'])
    await refused(await act(e1.id, 'approve', undefined, 2), 409, 'NOT_OPEN')
    // The same payment is recognised once
    const twin = await (
      await create({ ...base, document: 'INV-79', amount: 15000, evidence: A1 })
    ).json()
    await refused(await act(twin.id, 'approve', undefined, 1), 409, 'DUPLICATE_RECOGNITION')
    // Dispute holds unapproved proof under review; void keeps history and never touches approved cost
    assert.equal((await act(twin.id, 'dispute', {}, 1, fin)).status, 400)
    await refused(await act(e1.id, 'dispute', { reason: 'x' }, 2, fin), 409, 'NOT_DRAFT')
    assert.equal(
      (await act(twin.id, 'dispute', { reason: 'Looks like the same receipt' }, 1, fin)).status,
      200,
    )
    assert.equal((await row2(twin.id)).state, 'disputed')
    await refused(await act(twin.id, 'dispute', { reason: 'again' }, 2, fin), 409, 'NOT_DRAFT')
    await refused(await act(e1.id, 'void', { reason: 'x' }, 2), 409, 'ALREADY_APPROVED')
    assert.equal((await act(twin.id, 'void', { reason: 'Withdrawn' }, 2, fin)).status, 403)
    const vd = await act(twin.id, 'void', { reason: 'Withdrawn' }, 2)
    assert.equal((await vd.json()).state, 'void')
    assert.equal(
      (await q.query('select count(*)::int n from expense where id=$1', [twin.id])).rows[0].n,
      1,
    ) // history kept
    await refused(await act(twin.id, 'void', { reason: 'again' }, 3), 409, 'ALREADY_VOID')
    assert.equal(
      (await q.query(`select count(*)::int n from audit_event where target=$1`, [twin.id])).rows[0].n,
      3,
    )
    async function row2(id) {
      return (await q.query('select state from expense where id=$1', [id])).rows[0]
    }
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from expense where job=any($1) or purchase=any($2)', [jobs, purchases])
    await run('delete from dedup where key=any($1)', [keys])
    if (app) await app.close().catch(() => {})
    await run('delete from purchase where id=any($1)', [purchases])
    await run('delete from job where id=any($1)', [jobs])
    await run('delete from request where id=any($1)', [requests])
    await run('delete from vehicle where id=any($1)', [vehicles])
    await run('delete from provider where id=any($1)', [providers])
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
