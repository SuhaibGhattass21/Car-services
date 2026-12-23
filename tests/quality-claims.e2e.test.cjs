require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('claims: raise, review and decide against provider terms', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'cl' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    policy = randomUUID(),
    made = [],
    roles = [],
    keys = [],
    templates = [],
    jobs = [],
    requests = [],
    vehicles = [],
    lookups = [],
    services = [],
    works = [],
    items = [],
    quotes = [],
    cases = [],
    warranties = [],
    providers = []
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
    const csOps = ['get_claims', 'get_claims_id', 'post_claims'],
      mgrOps = ['get_claims', 'get_claims_id', 'post_claims_id_review', 'post_claims_id_decide']
    const cs = await account(
        'staff',
        csOps.map((o) => [o, 'organization']),
      ),
      mgr = await account(
        'staff',
        mgrOps.map((o) => [o, 'organization']),
      ),
      lim = await account(
        'staff',
        [...new Set([...csOps, ...mgrOps])].map((o) => [o, 'assigned']),
      ),
      nobody = await account('staff'),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const make = await lookup('make'),
      model = await lookup('model', make),
      category = await lookup('category')
    for (const kind of ['workflow', 'intake', 'qc']) {
      const id = randomUUID()
      templates.push(id)
      await q.query(
        `insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}','published')`,
        [id, kind, 't' + id.slice(0, 8)],
      )
    }
    await q.query(
      `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','draft')`,
      [policy, 'f' + tag],
    )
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
    const job = async (vehicle) => {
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
        `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,'closed')`,
        [id, 'J' + id.slice(0, 12), req, vehicle, cs.id],
      )
      return { id, req }
    }
    const J = await job(V),
      J2 = await job(V),
      JX = await job(VX)
    const warranty = async (j, provider, window) => {
      const item = randomUUID(),
        wk = randomUUID(),
        svc = randomUUID(),
        qt = randomUUID(),
        line = randomUUID(),
        id = randomUUID(),
        [workflow, intake, qc] = templates
      services.push(svc)
      items.push(item)
      works.push(wk)
      quotes.push(qt)
      warranties.push(id)
      await q.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,true)`,
        [svc, 's' + svc.slice(0, 8), category, workflow, intake, qc, policy],
      )
      await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [item, j.req, svc])
      await q.query(
        `insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s','completed')`,
        [wk, 'W' + wk.slice(0, 12), j.id, item],
      )
      await q.query(
        `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state)
 values($1,$2,$3,1,'repair',$4,now()+interval '1 day','t','EGP',0,0,0,0,0,0,0,0,'accepted')`,
        [qt, j.id, 'Q' + randomBytes(5).toString('hex'), policy],
      )
      await q.query(
        `insert into quote_line(id,quote,work,kind,description,qty,unit,cost,selling,discount,fee,total)
 values($1,$2,$3,'part','Part',1,'ea',1,1,0,0,1)`,
        [line, qt, wk],
      )
      await q.query(
        `insert into warranty(id,line,provider,terms,starts,ends,start_event) values($1,$2,$3,'t',$4,$5,'handover')`,
        [id, line, provider, window[0], window[1]],
      )
      return id
    }
    const provider = randomUUID()
    providers.push(provider)
    await q.query(
      `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'W','workshop',false,'+201000000009','a','[]','[]',true)`,
      [provider],
    )
    const day = 86400000
    const W1 = await warranty(J, provider, [new Date(Date.now() - day), new Date(Date.now() + day)]),
      W2 = await warranty(J, provider, [new Date(Date.now() - 3 * day), new Date(Date.now() - day)]),
      WX = await warranty(JX, provider, [null, null])
    const supportCase = async (j, state = 'open') => {
      const id = randomUUID()
      cases.push(id)
      await q.query(
        `insert into support_case(id,ref,job,vehicle,kind,summary,priority,opened,state)
 values($1,$2,$3,$4,'warranty','s',false,now(),$5)`,
        [id, 'SC' + id.slice(0, 12), j.id, V, state],
      )
      return id
    }
    const S1 = await supportCase(J),
      S2 = await supportCase(J, 'closed'),
      S3 = await supportCase(J),
      S4 = await supportCase(J)

    const call = (path, u, o = {}) => {
      const key = o.key ?? (o.method === 'POST' ? randomUUID() : null)
      if (key) keys.push(key)
      return fetch(root + '/claims' + path, {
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
    const create = (body, u = cs, key) => call('', u, { method: 'POST', body, key })
    const review = (id, body, match, u = mgr) =>
      call('/' + id + '/review', u, { method: 'POST', body, match })
    const decide = (id, body, match, u = mgr) =>
      call('/' + id + '/decide', u, { method: 'POST', body, match })
    const refused = async (r, status, c) => {
      assert.equal(r.status, status, c)
      assert.equal((await r.json()).code, c)
    }

    // Access and input
    assert.equal((await create({ support: S1, issue: 'x' }, null)).status, 401)
    assert.equal((await create({ support: S1, issue: 'x' }, nobody)).status, 403)
    assert.equal((await create({ support: S1, issue: 'x' }, cust)).status, 403)
    assert.equal((await create({ support: S1, issue: 'x' }, mgr)).status, 403)
    for (const bad of [
      {},
      { support: S1 },
      { issue: 'x' },
      { support: 'no', issue: 'x' },
      { support: S1, issue: ' ' },
      { support: S1, issue: 'x', extra: 1 },
      { support: S1, issue: 'x', coverage: 'no' },
    ])
      assert.equal((await create(bad)).status, 400, JSON.stringify(bad))
    assert.equal((await create({ support: S1, issue: 'x' }, cs, '')).status, 400)
    await refused(await create({ support: randomUUID(), issue: 'x' }), 404, 'NOT_FOUND')
    assert.equal((await create({ support: S1, issue: 'x' }, lim)).status, 404) // outside the caller's reach
    await refused(await create({ support: S2, issue: 'x' }), 409, 'CASE_CLOSED')
    await refused(await create({ support: S1, issue: 'x', coverage: WX }), 422, 'COVERAGE_MISMATCH')
    await refused(
      await create({ support: S1, issue: 'x', coverage: randomUUID() }),
      422,
      'COVERAGE_MISMATCH',
    )

    // Create
    const key = randomUUID()
    const r1 = await create({ support: S1, coverage: W1, issue: 'Pads squeal again' }, cs, key)
    assert.equal(r1.status, 201)
    const c1 = await r1.json()
    assert.equal(c1.state, 'pending')
    assert.equal(c1.version, 1)
    const row = (await q.query('select * from claim where id=$1', [c1.id])).rows[0]
    assert.equal(row.support, S1)
    assert.equal(row.coverage, W1)
    assert.equal(row.decision, 'pending')
    assert.equal(row.reviewer, null)
    assert.equal(
      (await (await create({ support: S1, coverage: W1, issue: 'Pads squeal again' }, cs, key)).json())
        .id,
      c1.id,
    )
    assert.equal((await create({ support: S1, issue: 'other' }, cs, key)).status, 409)
    await refused(await create({ support: S1, issue: 'again' }), 409, 'DUPLICATE_CLAIM')
    const c2 = await (await create({ support: S3, issue: 'No terms recorded' })).json()
    const c3 = await (await create({ support: S4, coverage: W2, issue: 'Terms ran out' })).json()

    // Read
    const rd = await call('/' + c1.id, cs)
    assert.equal(rd.status, 200)
    const b = await rd.json()
    assert.equal(b.issue, 'Pads squeal again')
    assert.equal(b.decision, 'pending')
    assert.equal(b.reviewer, undefined)
    assert.equal(rd.headers.get('etag'), '"1"')
    assert.equal((await call('/' + c1.id, lim)).status, 404)
    assert.equal((await call('/' + c1.id, nobody)).status, 403)
    assert.equal((await call('/nope', cs)).status, 400)
    assert.equal((await call('/' + randomUUID(), cs)).status, 404)
    const list = await (await call('?support=' + S1, cs)).json()
    assert.deepEqual(
      list.items.map((x) => x.id),
      [c1.id],
    )
    assert.equal((await (await call('?support=' + S1, lim)).json()).items.length, 0)
    assert.equal((await call('?support=nope', cs)).status, 400)
    assert.equal((await call('?bogus=1', cs)).status, 400)

    // Review comes before any decision
    const accept = {
      decision: 'accept',
      eligibility: 'Within terms',
      resolution: 'Replace pads',
      corrective_job: J2.id,
    }
    await refused(await decide(c1.id, accept, 1), 409, 'NOT_REVIEWED')
    assert.equal((await review(c1.id, { eligibility: 'Proof and terms checked' })).status, 400) // If-Match
    assert.equal((await review(c1.id, {}, 1)).status, 400)
    assert.equal((await review(c1.id, { eligibility: 'x' }, 1, cs)).status, 403)
    await refused(await review(c1.id, { eligibility: 'x' }, 5), 412, 'STALE_VERSION')
    const rv = await review(c1.id, { eligibility: 'Proof and terms checked' }, 1)
    assert.equal(rv.status, 200)
    assert.equal((await rv.json()).version, 2)
    const after = (await q.query('select reviewer,eligibility,decision from claim where id=$1', [c1.id]))
      .rows[0]
    assert.equal(after.reviewer, mgr.id)
    assert.equal(after.decision, 'pending')

    // Decide: only recorded, current terms accept a claim, and nothing opens work by itself
    await refused(await decide(c1.id, accept, 1), 412, 'STALE_VERSION')
    await refused(await decide(c1.id, { ...accept, corrective_job: JX.id }, 2), 422, 'INVALID_JOB')
    assert.equal((await decide(c1.id, { ...accept, decision: 'reject' }, 2)).status, 400) // no corrective job on a rejection
    assert.equal((await decide(c1.id, { ...accept, decision: 'maybe' }, 2)).status, 400)
    assert.equal((await decide(c1.id, accept, 2, cs)).status, 403)
    const jobsBefore = (await q.query('select count(*)::int n from job where vehicle=$1', [V])).rows[0].n
    const dk = randomUUID()
    const dec = await call('/' + c1.id + '/decide', mgr, {
      method: 'POST',
      body: accept,
      match: 2,
      key: dk,
    })
    assert.equal(dec.status, 200)
    const d1 = await dec.json()
    assert.equal(d1.state, 'accepted')
    assert.equal(d1.version, 3)
    const done = (
      await q.query('select decision,corrective_job,resolution from claim where id=$1', [c1.id])
    ).rows[0]
    assert.deepEqual(
      [done.decision, done.corrective_job, done.resolution],
      ['accepted', J2.id, 'Replace pads'],
    )
    assert.equal(
      (await q.query('select count(*)::int n from job where vehicle=$1', [V])).rows[0].n,
      jobsBefore,
    )
    assert.equal((await q.query('select state from job where id=$1', [J2.id])).rows[0].state, 'closed') // never reopened
    // A replayed decision does not decide twice
    const again = await call('/' + c1.id + '/decide', mgr, {
      method: 'POST',
      body: accept,
      match: 2,
      key: dk,
    })
    assert.equal((await again.json()).version, 3)
    await refused(await decide(c1.id, accept, 3), 409, 'NOT_PENDING')
    await refused(await review(c1.id, { eligibility: 'x' }, 3), 409, 'NOT_PENDING')
    assert.equal(
      (await q.query(`select count(*)::int n from audit_event where target=$1`, [c1.id])).rows[0].n,
      3,
    )

    // No recorded terms, or terms that no longer cover today, cannot be accepted
    assert.equal((await review(c2.id, { eligibility: 'No provider terms on file' }, 1)).status, 200)
    await refused(
      await decide(c2.id, { decision: 'accept', eligibility: 'e', resolution: 'r' }, 2),
      409,
      'NO_COVERAGE',
    )
    assert.equal((await review(c3.id, { eligibility: 'Terms ended yesterday' }, 1)).status, 200)
    await refused(
      await decide(c3.id, { decision: 'accept', eligibility: 'e', resolution: 'r' }, 2),
      409,
      'OUTSIDE_TERMS',
    )
    // A rejection stands on the same review
    const rej = await decide(
      c3.id,
      { decision: 'reject', eligibility: 'Outside terms', resolution: 'Quote repair' },
      2,
    )
    assert.equal((await rej.json()).state, 'rejected')
    assert.equal(
      (await q.query('select decision from claim where id=$1', [c3.id])).rows[0].decision,
      'rejected',
    )
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from claim where support=any($1)', [cases])
    await run('delete from support_case where id=any($1)', [cases])
    await run('delete from warranty where id=any($1)', [warranties])
    await run('delete from quote_line where quote=any($1)', [quotes])
    await run('delete from quotation where id=any($1)', [quotes])
    await run('delete from dedup where key=any($1)', [keys])
    if (app) await app.close().catch(() => {})
    await run('delete from work_order where id=any($1)', [works])
    await run('delete from request_item where id=any($1)', [items])
    await run('delete from job where id=any($1)', [jobs])
    await run('delete from request where id=any($1)', [requests])
    await run('delete from vehicle where id=any($1)', [vehicles])
    await run('delete from service where id=any($1)', [services])
    await run('delete from template where id=any($1)', [templates])
    await run('delete from policy where id=$1', [policy])
    await run('delete from provider where id=any($1)', [providers])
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
