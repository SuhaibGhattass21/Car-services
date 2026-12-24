require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('warranties: record documented provider coverage', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'wr' + randomBytes(4).toString('hex'),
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
    providers = [],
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
    const OPS = ['get_warranties', 'get_warranties_id', 'post_warranties']
    const tech = await account(
        'staff',
        OPS.map((o) => [o, 'organization']),
      ),
      lim = await account(
        'staff',
        OPS.map((o) => [o, 'assigned']),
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
      return { id, req }
    }
    const lineOf = async (j, state) => {
      const item = randomUUID(),
        wk = randomUUID(),
        svc = randomUUID(),
        qt = randomUUID(),
        line = randomUUID(),
        [workflow, intake, qc] = templates
      services.push(svc)
      items.push(item)
      works.push(wk)
      quotes.push(qt)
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
 values($1,$2,$3,1,'repair',$4,now()+interval '1 day','t','EGP',0,0,0,0,0,0,0,0,$5)`,
        [qt, j.id, 'Q' + randomBytes(5).toString('hex'), policy, state],
      )
      await q.query(
        `insert into quote_line(id,quote,work,kind,description,qty,unit,cost,selling,discount,fee,total)
 values($1,$2,$3,'part','Part',1,'ea',1,1,0,0,1)`,
        [line, qt, wk],
      )
      return line
    }
    const provider = async (active = true) => {
      const id = randomUUID()
      providers.push(id)
      await q.query(
        `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'P','supplier',false,'+201000000009','a','[]','[]',$2)`,
        [id, active],
      )
      return id
    }
    const asset = async (owner, state = 'clean') => {
      const id = randomUUID()
      assets.push(id)
      await q.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'application/pdf',10,'c',$4)`,
        [id, owner, 'k-' + id + tag, state],
      )
      return id
    }
    const J = await job(tech.id),
      JL = await job(lim.id)
    const L1 = await lineOf(J, 'accepted'),
      LP = await lineOf(J, 'published'),
      LL = await lineOf(JL, 'accepted')
    const P1 = await provider(),
      P2 = await provider(),
      PX = await provider(false)
    const proof = await asset(tech.p),
      foreign = await asset(cust.p),
      dirty = await asset(tech.p, 'quarantined')

    const call = (path, u, o = {}) => {
      const key = o.key ?? (o.method === 'POST' ? randomUUID() : null)
      if (key) keys.push(key)
      return fetch(root + '/warranties' + path, {
        method: o.method ?? 'GET',
        headers: {
          ...(o.body ? { 'content-type': 'application/json' } : {}),
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(key && o.key !== '' ? { 'idempotency-key': key } : {}),
        },
        body: o.body ? JSON.stringify(o.body) : undefined,
      })
    }
    const create = (body, u = tech, key) => call('', u, { method: 'POST', body, key })
    const refused = async (r, status, c) => {
      assert.equal(r.status, status, c)
      assert.equal((await r.json()).code, c)
    }
    const base = {
      line: L1,
      provider: P1,
      terms: 'Pads: 6 months parts and labour',
      start_event: 'handover',
    }

    // Access and input
    assert.equal((await create(base, null)).status, 401)
    assert.equal((await create(base, nobody)).status, 403)
    assert.equal((await create(base, cust)).status, 403)
    for (const bad of [
      {},
      { ...base, line: 'no' },
      { ...base, provider: undefined },
      { ...base, terms: ' ' },
      { ...base, start_event: undefined },
      { ...base, starts: '2026-01-01' },
      { ...base, starts: '2026-06-01T00:00:00Z', ends: '2026-01-01T00:00:00Z' },
      { ...base, extra: 1 },
      { ...base, evidence: 'no' },
    ])
      assert.equal((await create(bad)).status, 400, JSON.stringify(bad))
    assert.equal((await create(base, tech, '')).status, 400)
    // Only coverage for a line the caller reaches, of an accepted quotation, by an active provider
    await refused(await create({ ...base, line: randomUUID() }), 404, 'NOT_FOUND')
    assert.equal((await create({ ...base, line: L1 }, lim)).status, 404)
    await refused(await create({ ...base, line: LP }), 409, 'LINE_NOT_ACCEPTED')
    await refused(await create({ ...base, provider: PX }), 422, 'INVALID_PROVIDER')
    await refused(await create({ ...base, provider: randomUUID() }), 422, 'INVALID_PROVIDER')
    await refused(await create({ ...base, evidence: foreign }), 422, 'INVALID_ASSET')
    await refused(await create({ ...base, evidence: dirty }), 422, 'INVALID_ASSET')
    assert.equal(
      (await q.query('select count(*)::int n from warranty where line=any($1)', [[L1, LP]])).rows[0].n,
      0,
    )

    // Record
    const key = randomUUID()
    const full = {
      ...base,
      starts: '2026-01-01T00:00:00Z',
      ends: '2026-07-01T00:00:00Z',
      exclusions: 'Wear and abuse',
      evidence: proof,
    }
    const r1 = await create(full, tech, key)
    assert.equal(r1.status, 201)
    const w1 = await r1.json()
    assert.equal(w1.version, 1)
    assert.deepEqual(w1.related, [L1])
    const row = (await q.query('select * from warranty where id=$1', [w1.id])).rows[0]
    assert.deepEqual(
      [row.line, row.provider, row.terms, row.start_event, row.exclusions, row.evidence],
      [L1, P1, base.terms, 'handover', 'Wear and abuse', proof],
    )
    assert.equal(row.starts.toISOString(), '2026-01-01T00:00:00.000Z')
    assert.equal((await (await create(full, tech, key)).json()).id, w1.id)
    await refused(await create(base), 409, 'DUPLICATE_WARRANTY')
    // Another provider may cover the same line; dates and proof are optional
    const w2 = await (
      await create({ ...base, provider: P2, terms: 'Own terms', start_event: 'install' })
    ).json()
    assert.equal(
      (await q.query('select starts,ends,evidence from warranty where id=$1', [w2.id])).rows[0].starts,
      null,
    )
    const wl = await (await create({ ...base, line: LL, provider: P2 }, lim)).json()

    // Read
    const rd = await call('/' + w1.id, tech)
    assert.equal(rd.status, 200)
    const b = await rd.json()
    assert.equal(b.provider, P1)
    assert.equal(b.exclusions, 'Wear and abuse')
    assert.equal(b.starts, '2026-01-01T00:00:00.000000Z')
    assert.equal(rd.headers.get('etag'), '"1"')
    assert.equal((await call('/' + w1.id, lim)).status, 404)
    assert.equal((await call('/' + wl.id, lim)).status, 200)
    assert.equal((await call('/' + w1.id, nobody)).status, 403)
    assert.equal((await call('/' + w1.id, cust)).status, 403)
    assert.equal((await call('/nope', tech)).status, 400)
    assert.equal((await call('/' + randomUUID(), tech)).status, 404)
    const byLine = await (await call('?line=' + L1, tech)).json()
    assert.deepEqual(byLine.items.map((x) => x.id).sort(), [w1.id, w2.id].sort())
    assert.deepEqual(
      (await (await call('?provider=' + P1 + '&evidence=' + proof, tech)).json()).items.map((x) => x.id),
      [w1.id],
    )
    assert.deepEqual(
      (await (await call('', lim)).json()).items.map((x) => x.id),
      [wl.id],
    )
    assert.equal((await call('?line=nope', tech)).status, 400)
    assert.equal((await call('?bogus=1', tech)).status, 400)
    // The record feeds the owner's own list for the job, without the provider
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where target=$1 and action='warranty_create'`,
          [w1.id],
        )
      ).rows[0].n,
      1,
    )
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from warranty where line in (select id from quote_line where quote=any($1))', [
      quotes,
    ])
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
