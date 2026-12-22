require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('quotes: Finance freezes a priced draft from authorized inputs', { timeout: 180000 }, async () => {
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
    resources = [],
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
  const offers = [],
    parts = [],
    diags = [],
    pols = []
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
    const fin = await account('staff', [['post_jobs_id_quotes', 'organization']]),
      narrow = await account('staff', [['post_jobs_id_quotes', 'assigned']]),
      nobody = await account('staff'),
      owner = await account('customer')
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
    const work = async (j, state, qc = []) => {
      const item = randomUUID(),
        id = randomUUID()
      L.items.push(item)
      L.works.push(id)
      await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
        item,
        j.req,
        await newService(),
      ])
      await q.query(`insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s',$5)`, [
        id,
        'W' + id.slice(0, 12),
        j.id,
        item,
        state,
      ])
      for (const [result, critical, age] of qc ?? []) {
        const sub = randomUUID(),
          rep = randomUUID()
        L.subs.push(sub)
        L.qcs.push(rep)
        await q.query(`insert into submission(id,template,work,captured) values($1,$2,$3,now())`, [
          sub,
          L.templates[2],
          id,
        ])
        await q.query(
          `insert into qc_report(id,work,form,method,reviewer,findings,critical,result,created_at) values($1,$2,$3,'remote',$4,'f',$5,$6,now()-($7::int*interval '1 minute'))`,
          [rep, id, sub, ops.id, critical, result, age],
        )
      }
      return id
    }
    const base = url.replace('/requests', '/jobs')
    const send = (path, b, u, o = {}) => {
      const key = o.key ?? randomUUID()
      keys.push(key)
      return fetch(base + path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.nokey ? {} : { 'idempotency-key': key }),
          ...(o.match ? { 'if-match': `"${o.match}"` } : {}),
        },
        body: JSON.stringify(b),
      })
    }
    const get = (path, u) =>
      fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const refuse2 = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const when = (mins) => new Date(Date.now() - mins * 60000).toISOString()
    const g = (r) => r.json()
    const post = (jobId, b, u, match, o = {}) => send(`/${jobId}/quotes`, b, u, { match, ...o })
    const pol = async (values, state = 'approved') => {
      const id = randomUUID()
      pols.push(id)
      await q.query(
        `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,$3,$4)`,
        [id, 'pq' + tag + pols.length, JSON.stringify(values), state],
      )
      return id
    }
    const price = {
      fixed_minor: 1000,
      minimum_minor: 5000,
      rate: 0.1,
      eligible_components: ['labor', 'part'],
      rounding_method: 'half_up',
    }
    const P = await pol(price),
      Pdraft = await pol(price, 'draft'),
      Pcfg = await pol({ schema_version: 1, settings: {} }),
      Pround = await pol({ ...price, rounding_method: 'banker' })
    const diag = async (w, state = 'validated') => {
      const form = randomUUID(),
        id = randomUUID()
      L.subs.push(form)
      diags.push(id)
      await q.query(`insert into submission(id,template,work,captured) values($1,$2,$3,now())`, [
        form,
        L.templates[0],
        w,
      ])
      await q.query(
        `insert into diagnosis(id,work,author,form,symptoms,findings,components,proposed,labor,severity,eta,state)
 values($1,$2,$3,$4,'s','f','[]','p',1000,'low',now()+interval '1 day',$5)`,
        [id, w, narrow.id, form, state],
      )
      return id
    }
    const part = async (w) => {
      const id = randomUUID()
      parts.push(id)
      await q.query(
        `insert into part_request(id,work,description,qty,unit,specification,condition,requested_by,state) values($1,$2,'Pads',2,'set','spec','new',$3,'sourcing')`,
        [id, w, narrow.id],
      )
      return id
    }
    const jA = await job({ coordinator: narrow.id }),
      jB = await job({ coordinator: nobody.id }),
      jClosed = await job({ coordinator: narrow.id, state: 'closed' })
    const w1 = await work(jA, 'pending'),
      w2 = await work(jA, 'authorized'),
      w3 = await work(jA, 'pending'),
      wDone = await work(jA, 'completed'),
      wB = await work(jB, 'pending'),
      wClosed = await work(jClosed, 'pending')
    await diag(w1)
    await diag(w2)
    await diag(w3, 'draft')
    await diag(wB)
    const p1 = await part(w1),
      pB = await part(wB)
    const reqOf = async (j) =>
      (await q.query('select request from job where id=$1', [j.id])).rows[0].request
    const offer = async (j, state, revision = 0) => {
      const id = randomUUID()
      offers.push(id)
      await q.query(
        `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,$3,'initial',0,0,$4,$5,$6)`,
        [id, await reqOf(j), revision, P, narrow.id, state],
      )
      return id
    }
    const oOk = await offer(jA, 'accepted'),
      oDraft = await offer(jA, 'draft', 1),
      oOther = await offer(jB, 'accepted')
    const L1 = (o = {}) => ({
      work: w1,
      kind: 'labor',
      description: 'Brake job',
      qty: 2,
      unit: 'hour',
      cost: 30000,
      selling: 50000,
      discount: 0,
      fee: 0,
      ...o,
    })
    const body = (o = {}) => ({
      kind: 'repair',
      policy: P,
      terms: 'Valid for one week',
      expires: new Date(Date.now() + 7 * 86400000).toISOString(),
      deposit: 10000,
      lines: [L1()],
      ...o,
    })
    const mk = (b, u = fin, o = {}) => post(jA.id, b, u, 1, o)
    const qRow = async (id) => (await q.query('select * from quotation where id=$1', [id])).rows[0]
    assert.equal((await mk(body(), null)).status, 401)
    for (const bad of [
      [],
      {},
      { ...body(), extra: 1 },
      body({ kind: 'x' }),
      body({ policy: 'x' }),
      body({ terms: ' ' }),
      body({ expires: 'soon' }),
      body({ deposit: -1 }),
      body({ deposit: 0.5 }),
      body({ lines: [] }),
      body({ lines: [L1({ qty: 0 })] }),
      body({ lines: [L1({ qty: 1.00001 })] }),
      body({ lines: [L1({ kind: 'tax' })] }),
      body({ lines: [L1({ cost: -5 })] }),
      body({ lines: [{ ...L1(), extra: 1 }] }),
      body({ previous: 'x' }),
      body({ offer: 'x' }),
    ])
      assert.equal((await mk(bad)).status, 400, JSON.stringify(bad))
    assert.equal((await mk(null)).status, 400)
    assert.equal((await post(jA.id, body(), fin, null)).status, 400)
    assert.equal((await mk(body(), fin, { nokey: true })).status, 400)
    assert.equal((await post('nope', body(), fin, 1)).status, 400)
    for (const u of [nobody, owner]) assert.equal((await mk(body(), u)).status, 403)
    await refuse2(await post(jB.id, body({ lines: [L1({ work: wB })] }), narrow, 1), 404, 'NOT_FOUND')
    await refuse2(await post(randomUUID(), body(), fin, 1), 404, 'NOT_FOUND')
    await refuse2(await post(jA.id, body(), fin, 9), 412, 'STALE_VERSION')
    await refuse2(
      await post(jClosed.id, body({ lines: [L1({ work: wClosed })] }), fin, 1),
      409,
      'JOB_NOT_OPEN',
    )
    // Prices come only from an approved price policy this service can apply.
    for (const p of [randomUUID(), Pdraft, Pcfg])
      await refuse2(await mk(body({ policy: p })), 422, 'INVALID_POLICY')
    await refuse2(await mk(body({ policy: Pround })), 422, 'UNSUPPORTED_ROUNDING')
    // The lines must rest on this job's live work orders, its own part requests and validated findings.
    for (const w of [wB, randomUUID()])
      await refuse2(await mk(body({ lines: [L1({ work: w })] })), 422, 'INVALID_WORK')
    await refuse2(await mk(body({ lines: [L1({ work: wDone })] })), 409, 'WORK_CLOSED')
    await refuse2(await mk(body({ lines: [L1({ kind: 'part', part: pB })] })), 422, 'INVALID_PART')
    await refuse2(
      await mk(body({ lines: [L1({ work: w2, kind: 'part', part: p1 })] })),
      422,
      'INVALID_PART',
    )
    await refuse2(await mk(body({ lines: [L1({ work: w3 })] })), 409, 'NO_VALIDATED_ESTIMATE')
    await refuse2(await mk(body({ lines: [L1(), L1({ work: w3 })] })), 409, 'NO_VALIDATED_ESTIMATE')
    for (const o of [oDraft, oOther, randomUUID()])
      await refuse2(await mk(body({ offer: o })), 422, 'INVALID_OFFER')
    await refuse2(
      await mk(body({ expires: new Date(Date.now() - 1000).toISOString() })),
      422,
      'INVALID_EXPIRY',
    )
    await refuse2(await mk(body({ deposit: 100001 })), 422, 'DEPOSIT_TOO_HIGH')
    await refuse2(await mk(body({ lines: [L1({ discount: 1 })] })), 422, 'DISCOUNT_NEEDS_APPROVAL')
    assert.equal(
      (await q.query('select count(*)::int n from quotation where job=$1', [jA.id])).rows[0].n,
      0,
    )
    // Pricing: labor 2h x 30000 = 60000 cost; parts 1.5 x 10001 = 15001.5 -> 15002; the fee line is never in the basis.
    const lines = [
      L1(),
      L1({
        kind: 'part',
        part: p1,
        description: 'Pads',
        qty: 1.5,
        unit: 'set',
        cost: 10001,
        selling: 20001,
        fee: 250,
        brand: 'Brembo',
        condition: 'new',
        warranty: '1 year',
      }),
      L1({ kind: 'fee', description: 'Coordination', qty: 1, unit: 'job', cost: 99999, selling: 700 }),
    ]
    const key = randomUUID(),
      full = body({ lines, offer: oOk, deposit: 50000 })
    const r1 = await mk(full, fin, { key })
    assert.equal(r1.status, 200, JSON.stringify(await r1.clone().json()))
    assert.equal(r1.headers.get('etag'), '"1"')
    const rec = await g(r1)
    assert.deepEqual([rec.version, rec.state, rec.related], [1, 'draft', [jA.id]])
    assert.deepEqual(await g(await mk(full, fin, { key })), rec)
    await refuse2(await mk({ ...full, terms: 'Other' }, fin, { key }), 409, 'IDEMPOTENCY_CONFLICT')
    const row = await qRow(rec.id)
    // Basis 60000 + 15002 = 75002. Fee = 1000 + 10% of 75002 = 8500.2 -> 8500 (above the minimum 5000).
    // Totals: 100000 + (30002 + 250) + 700 = 130952.
    assert.deepEqual(
      [
        row.job,
        row.revision,
        row.previous,
        row.kind,
        row.policy,
        row.offer,
        row.currency,
        row.state,
        row.digest,
      ],
      [jA.id, 1, null, 'repair', P, oOk, 'EGP', 'draft', null],
    )
    assert.deepEqual(
      [
        row.cost_basis,
        row.fixed,
        row.rate,
        row.minimum,
        row.company_fee,
        row.discount,
        row.total,
        row.deposit,
      ].map(String),
      ['75002', '1000', '0.10000000', '5000', '8500', '0', '130952', '50000'],
    )
    assert.ok(row.ref.startsWith('QT-'))
    const ql = (await q.query('select * from quote_line where quote=$1 order by selling desc', [rec.id]))
      .rows
    assert.deepEqual(
      ql.map((l) => [l.kind, String(l.qty), String(l.total)]),
      [
        ['labor', '2.0000', '100000'],
        ['part', '1.5000', '30252'],
        ['fee', '1.0000', '700'],
      ],
    )
    const pad = ql.find((l) => l.kind === 'part')
    assert.deepEqual(
      [pad.part, pad.brand, pad.condition, pad.warranty, String(pad.cost), String(pad.fee)],
      [p1, 'Brembo', 'new', '1 year', '10001', '250'],
    )
    assert.equal((await q.query('select version from job where id=$1', [jA.id])).rows[0].version, 1)
    const aud = (
      await q.query(`select after_data from audit_event where action='quote_create' and target=$1`, [
        rec.id,
      ])
    ).rows
    assert.deepEqual(
      [aud[0].after_data.ref, aud[0].after_data.total, aud[0].after_data.lines],
      [row.ref, '130952', 3],
    )
    // A small basis falls back to the minimum fee, and a line kind that is not eligible adds nothing to it.
    const small = await g(
      await mk(
        body({
          kind: 'diagnostic',
          lines: [L1({ work: w3, cost: 1000, qty: 1, selling: 3000 })],
          deposit: 0,
        }),
      ),
    )
    const srow = await qRow(small.id)
    assert.deepEqual([srow.cost_basis, srow.company_fee, srow.total].map(String), [
      '1000',
      '5000',
      '3000',
    ])
    // Revisions: same reference, next number, and a pending version stops standing.
    const rev2 = await g(await mk(body({ previous: rec.id }), fin))
    const r2 = await qRow(rev2.id)
    assert.deepEqual([r2.ref, r2.revision, r2.previous, r2.state], [row.ref, 2, rec.id, 'draft'])
    assert.deepEqual(rev2.related, [jA.id, rec.id])
    assert.equal((await qRow(rec.id)).state, 'draft')
    await q.query(`update quotation set state='published' where id=$1`, [rev2.id])
    const before = (await qRow(rev2.id)).version
    const rev3 = await g(await mk(body({ previous: rev2.id }), fin))
    assert.equal((await qRow(rev3.id)).revision, 3)
    const old = await qRow(rev2.id)
    assert.deepEqual([old.state, old.version], ['invalidated', before + 1])
    assert.equal(
      (
        await q.query(`select after_data from audit_event where action='quote_create' and target=$1`, [
          rev3.id,
        ])
      ).rows[0].after_data.previous_invalidated,
      true,
    )
    await refuse2(await mk(body({ previous: rec.id })), 409, 'PREVIOUS_SUPERSEDED')
    await refuse2(await mk(body({ previous: rev2.id })), 409, 'PREVIOUS_SUPERSEDED')
    await refuse2(await mk(body({ previous: small.id, kind: 'repair' })), 422, 'KIND_MISMATCH')
    await q.query(`update quotation set state='accepted' where id=$1`, [small.id])
    await refuse2(
      await mk(body({ kind: 'diagnostic', previous: small.id, lines: [L1({ work: w3 })] })),
      409,
      'PREVIOUS_ACCEPTED',
    )
    const other = await g(await post(jB.id, body({ lines: [L1({ work: wB })] }), fin, 1))
    await refuse2(await mk(body({ previous: other.id })), 422, 'INVALID_PREVIOUS')
    await refuse2(await mk(body({ previous: randomUUID() })), 422, 'INVALID_PREVIOUS')
    // Two revisions racing from the same version: one wins.
    const race = await Promise.all([1, 2].map(() => mk(body({ previous: rev3.id }), fin)))
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 409])
    assert.equal((await g(race.find((r) => r.status === 409))).code, 'PREVIOUS_SUPERSEDED')
    // The narrow grant prices only what it reaches.
    assert.equal((await mk(body({ lines: [L1({ work: w2 })] }), narrow)).status, 200)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const run0 = (sql, p) => q.query(sql, p).catch(() => {})
    await run0(
      'delete from quote_line where quote in (select id from quotation where job in (select id from job where request in (select id from request where vehicle=any($1))))',
      [L.vehicles],
    )
    await run0(
      'delete from audit_event where target in (select id from quotation where job in (select id from job where request in (select id from request where vehicle=any($1))))',
      [L.vehicles],
    )
    await run0(
      'delete from quotation where job in (select id from job where request in (select id from request where vehicle=any($1))) AND previous IS NOT NULL',
      [L.vehicles],
    )
    await run0(
      'delete from quotation where job in (select id from job where request in (select id from request where vehicle=any($1)))',
      [L.vehicles],
    )
    await run0('delete from fee_offer where id=any($1)', [offers])
    await run0('delete from part_request where id=any($1)', [parts])
    await run0('delete from diagnosis where id=any($1)', [diags])
    await run0('delete from policy where id=any($1)', [pols])
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from reservation where resource=any($1)', [resources])
    await run('delete from resource where id=any($1)', [resources])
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
    await run('delete from qc_report where id=any($1)', [L.qcs])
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
