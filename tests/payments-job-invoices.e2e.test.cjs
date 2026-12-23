require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('job invoices: build a draft from accepted charges', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'ji' + randomBytes(4).toString('hex'),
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
    quotes = []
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
    const OPS = ['post_jobs_id_invoices', 'post_invoices_id_issue']
    const fin = await account(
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
    const job = async (state = 'active', coordinator = fin.id) => {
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
        `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,$6)`,
        [id, 'J' + id.slice(0, 12), req, vehicle, coordinator, state],
      )
      return { id, req }
    }
    const workOf = async (j) => {
      const item = randomUUID(),
        id = randomUUID(),
        svc = randomUUID(),
        [workflow, intake, qc] = templates
      services.push(svc)
      items.push(item)
      works.push(id)
      await q.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,true)`,
        [svc, 's' + svc.slice(0, 8), category, workflow, intake, qc, policy],
      )
      await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [item, j.req, svc])
      await q.query(
        `insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s','in_progress')`,
        [id, 'W' + id.slice(0, 12), j.id, item],
      )
      return id
    }
    const quote = async (j, work, state, prices) => {
      const id = randomUUID(),
        out = []
      quotes.push(id)
      await q.query(
        `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state)
 values($1,$2,$3,1,'repair',$4,now()+interval '1 day','t','EGP',0,0,0,0,0,0,0,0,$5)`,
        [id, j.id, 'Q' + randomBytes(5).toString('hex'), policy, state],
      )
      for (const [selling, discount] of prices) {
        const l = randomUUID()
        out.push(l)
        await q.query(
          `insert into quote_line(id,quote,work,kind,description,qty,unit,cost,selling,discount,fee,total)
 values($1,$2,$3,'part','Brake pads',2,'ea',1,$4,$5,0,$6)`,
          [l, id, work, selling, discount, selling * 2 - discount],
        )
      }
      return out
    }
    const offer = async (j, state, amounts) => {
      const id = randomUUID(),
        out = []
      await q.query(
        `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,1,'initial',$3,0,$4,$5,$6)`,
        [id, j.req, amounts.reduce((a, b) => a + b, 0), policy, fin.id, state],
      )
      for (const amount of amounts) {
        const c = randomUUID()
        out.push(c)
        await q.query(`insert into fee_component(id,offer,description,amount) values($1,$2,'Fee',$3)`, [
          c,
          id,
          amount,
        ])
      }
      return out
    }
    const post = (id, body, u = fin, key = randomUUID()) => {
      keys.push(key)
      return fetch(`${root}/jobs/${id}/invoices`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(key ? { 'idempotency-key': key } : {}),
        },
        body: JSON.stringify(body),
      })
    }
    const issue = (id) => {
      const key = randomUUID()
      keys.push(key)
      return fetch(`${root}/invoices/${id}/issue`, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + fin.token, 'idempotency-key': key, 'if-match': '"1"' },
      })
    }
    const refused = async (r, status, c) => {
      assert.equal(r.status, status, c)
      assert.equal((await r.json()).code, c)
    }

    const J = await job(),
      JB = await job(),
      JC = await job('closed'),
      JL = await job('active', lim.id)
    const w = await workOf(J),
      wB = await workOf(JB)
    const [qa, qb] = await quote(J, w, 'accepted', [
        [500, 0],
        [300, 100],
      ]),
      [qOpen] = await quote(J, w, 'published', [[700, 0]]),
      [qOther] = await quote(JB, wB, 'accepted', [[100, 0]])
    const [fa, fb] = await offer(J, 'accepted', [300, 600]),
      [fOpen] = await offer(JB, 'published', [50])

    // Access and input
    assert.equal((await post(J.id, { source_lines: [qa] }, null)).status, 401)
    assert.equal((await post(J.id, { source_lines: [qa] }, nobody)).status, 403)
    assert.equal((await post(J.id, { source_lines: [qa] }, cust)).status, 403)
    assert.equal((await post(J.id, {})).status, 400)
    assert.equal((await post(J.id, { source_lines: [] })).status, 400)
    assert.equal((await post(J.id, { source_lines: [qa, qa] })).status, 400)
    assert.equal((await post(J.id, { source_lines: ['nope'] })).status, 400)
    assert.equal((await post(J.id, { source_lines: [qa], extra: 1 })).status, 400)
    assert.equal((await post(J.id, { source_lines: [qa] }, fin, '')).status, 400)
    assert.equal((await post('nope', { source_lines: [qa] })).status, 400)
    assert.equal((await post(randomUUID(), { source_lines: [qa] })).status, 404)
    assert.equal((await post(J.id, { source_lines: [qa] }, lim)).status, 404) // outside the caller's reach
    await refused(await post(JC.id, { source_lines: [qa] }), 409, 'JOB_CLOSED')

    // Only charges the customer accepted, on this job
    await refused(await post(J.id, { source_lines: [qOpen] }), 422, 'INVALID_SOURCE')
    await refused(await post(J.id, { source_lines: [qOther] }), 422, 'INVALID_SOURCE')
    await refused(await post(J.id, { fee_components: [fOpen] }), 422, 'INVALID_SOURCE')
    await refused(await post(J.id, { source_lines: [randomUUID()] }), 422, 'INVALID_SOURCE')
    assert.equal(
      (await q.query('select count(*)::int n from invoice where job=$1', [J.id])).rows[0].n,
      0,
      'a refused build writes nothing',
    )

    // Build: lines are snapshots of the accepted charges and the total is their sum
    const key = randomUUID()
    const r1 = await post(J.id, { source_lines: [qa, qb], fee_components: [fa] }, fin, key)
    assert.equal(r1.status, 201)
    const b1 = await r1.json()
    assert.equal(b1.state, 'draft')
    assert.equal(b1.version, 1)
    assert.deepEqual(b1.related, [J.id])
    const inv = (await q.query('select * from invoice where id=$1', [b1.id])).rows[0]
    assert.equal(inv.state, 'draft')
    assert.equal(inv.job, J.id)
    assert.equal(inv.revision, 1)
    assert.equal(Number(inv.total), 1000 + 500 + 300) // 500*2 + (300*2-100) + 300
    assert.equal(Number(inv.discount) + Number(inv.taxes), 0)
    assert.equal(inv.issued, null)
    const lines = (
      await q.query(
        'select quote_line,component,description,qty::float8 qty,price::int price,discount::int discount,total::int total from invoice_line where invoice=$1',
        [b1.id],
      )
    ).rows
    assert.equal(lines.length, 3)
    const la = lines.find((x) => x.quote_line === qa)
    assert.deepEqual(
      [la.description, la.qty, la.price, la.discount, la.total],
      ['Brake pads', 2, 500, 0, 1000],
    )
    const lf = lines.find((x) => x.component === fa)
    assert.deepEqual([lf.qty, lf.price, lf.total], [1, 300, 300])
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where target=$1 and action='invoice_build'`,
          [b1.id],
        )
      ).rows[0].n,
      1,
    )
    // Retrying with the same key replays the receipt and creates nothing more
    const again = await post(J.id, { source_lines: [qa, qb], fee_components: [fa] }, fin, key)
    assert.equal((await again.json()).id, b1.id)
    assert.equal(
      (await q.query('select count(*)::int n from invoice where job=$1', [J.id])).rows[0].n,
      1,
    )
    // The same key for a different request is refused
    assert.equal((await post(J.id, { source_lines: [qa] }, fin, key)).status, 409)

    // A charge sits on one live invoice
    await refused(await post(J.id, { source_lines: [qa] }), 409, 'ALREADY_BILLED')
    await refused(await post(J.id, { fee_components: [fa, fb] }), 409, 'ALREADY_BILLED')
    // The unbilled component still builds a second draft
    const r2 = await post(J.id, { fee_components: [fb] })
    assert.equal(r2.status, 201)
    const d2 = (await r2.json()).id

    // An issued invoice blocks a fresh build and is replaced by a named revision
    // A charge freed from its draft can be billed again
    await q.query('delete from invoice_line where invoice=$1', [d2])
    await q.query('delete from invoice where id=$1', [d2])
    assert.equal((await issue(b1.id)).status, 200)
    await refused(await post(J.id, { fee_components: [fb] }), 409, 'ISSUED_EXISTS')
    await refused(
      await post(J.id, { previous: b1.id, fee_components: [fb] }),
      400,
      'INVALID_INPUT', // a revision says why
    )
    await refused(
      await post(J.id, { previous: randomUUID(), fee_components: [fb], reason: 'x' }),
      422,
      'PREVIOUS_INVALID',
    )
    await refused(
      await post(JB.id, { previous: b1.id, source_lines: [qOther], reason: 'x' }),
      422,
      'PREVIOUS_INVALID', // another job's invoice
    )
    const rev = await post(J.id, {
      previous: b1.id,
      source_lines: [qa, qb],
      fee_components: [fa, fb],
      reason: 'Add the second fee',
    })
    assert.equal(rev.status, 201)
    const b3 = await rev.json()
    assert.deepEqual(b3.related, [J.id, b1.id])
    const r3 = (
      await q.query('select ref,revision,previous,total::int total,state from invoice where id=$1', [
        b3.id,
      ])
    ).rows[0]
    assert.equal(r3.ref, inv.ref)
    assert.equal(r3.revision, 2)
    assert.equal(r3.previous, b1.id)
    assert.equal(r3.state, 'draft')
    assert.equal(r3.total, 1000 + 500 + 300 + 600)
    // Only one revision may replace an invoice
    await refused(
      await post(J.id, { previous: b1.id, fee_components: [fb], reason: 'again' }),
      409,
      'PREVIOUS_REPLACED',
    )
    // The revision issues and supersedes the first invoice
    assert.equal((await issue(b3.id)).status, 200)
    assert.equal(
      (await q.query('select state from invoice where id=$1', [b1.id])).rows[0].state,
      'superseded',
    )
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from invoice_line where invoice in (select id from invoice where job=any($1))', [
      jobs,
    ])
    await run('update invoice set previous=null where job=any($1)', [jobs])
    await run('delete from invoice where job=any($1)', [jobs])
    await run('delete from quote_line where quote=any($1)', [quotes])
    await run('delete from quotation where id=any($1)', [quotes])
    await run(
      'delete from fee_component where offer in (select id from fee_offer where request=any($1))',
      [requests],
    )
    await run('delete from fee_offer where request=any($1)', [requests])
    await run('delete from audit_event where actor=any($1)', [made])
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
