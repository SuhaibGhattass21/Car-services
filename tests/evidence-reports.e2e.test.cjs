require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('reports: allow-listed aggregates within the caller reach', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'rp' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    deptB = randomUUID(),
    made = [],
    roles = [],
    jobs = [],
    requests = [],
    vehicles = [],
    lookups = [],
    taskRole = randomUUID()
  let app
  const extras = { expenses: [], settlements: [], assets: [] }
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
    for (const [id, code] of [
      [dept, tag + 'a'],
      [deptB, tag + 'b'],
    ])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [id, code],
      )
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
      taskRole,
      'tr' + tag,
    ])
    const grants = (scope, extra = []) =>
      [
        'get_reports_report',
        'get_jobs',
        'get_invoices',
        'get_tasks',
        'get_expenses',
        'get_settlements',
        ...extra,
      ].map((o) => [o, scope])
    const mgr = await account('staff', grants('organization')),
      deptMgr = await account('staff', grants('department')),
      reportOnly = await account('staff', [['get_reports_report', 'organization']]),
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
    const job = async (state, daysAgo) => {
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
        `insert into job(id,ref,request,vehicle,coordinator,state,created_at,updated_at)
 values($1,$2,$3,$4,$5,$6,now()-($7::int*interval '1 day'),now()-($7::int*interval '1 day'))`,
        [id, 'J' + id.slice(0, 12), req, vehicle, mgr.id, state, daysAgo],
      )
      return { id, req }
    }
    const J1 = await job('active', 2),
      J2 = await job('active', 3),
      J3 = await job('closed', 4)
    await job('active', 60) // outside the period asked for below
    const task = (j, department, state, due) =>
      q.query(
        `insert into task(id,department,role,job,kind,target_type,target,state,due)
 values($1,$2,$3,$4,'k','job',$5,$6,$7)`,
        [randomUUID(), department, taskRole, j?.id ?? null, j?.id ?? randomUUID(), state, due],
      )
    const past = new Date(Date.now() - 3600000),
      future = new Date(Date.now() + 3600000)
    await task(J1, dept, 'queued', past)
    await task(J1, dept, 'claimed', past)
    await task(J1, dept, 'queued', future)
    await task(J1, dept, 'approved', past)
    await task(J1, dept, 'queued', null)
    await task(J2, deptB, 'queued', past)
    const invoice = (j, state, total) =>
      q.query(
        `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state) values($1,$2,1,$3,'EGP',0,0,$4,$5)`,
        [randomUUID(), 'I' + randomUUID().slice(0, 12), j.id, total, state],
      )
    await invoice(J1, 'issued', 1000)
    await invoice(J2, 'issued', 500)
    await invoice(J3, 'draft', 200)
    // Money: what jobs cost, what partners were paid for it, and an advance no expense has claimed
    const cat = await lookup('expense_category'),
      proof = randomUUID()
    await q.query(
      `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'application/pdf',10,'c','clean')`,
      [proof, mgr.p, 'k-' + proof + tag],
    )
    extras.assets.push(proof)
    const expense = async (job, payee, amount, state = 'approved', daysAgo = 2) => {
      const id = randomUUID()
      extras.expenses.push(id)
      await q.query(
        `insert into expense(id,job,payee,category,amount,incurred,state)
 values($1,$2,$3,$4,$5,now()-($6::int*interval '1 day'),$7)`,
        [id, job, payee, cat, amount, daysAgo, state],
      )
      return id
    }
    const settlement = async (payee, amount, state, items = []) => {
      const id = randomUUID(),
        done = state === 'paid' || state === 'reversed'
      extras.settlements.push(id)
      await q.query(
        `insert into settlement(id,payee,amount,method,reference,state,paid_at,proof)
 values($1,$2,$3,'transfer',$4,$5,$6,$7)`,
        [id, payee, amount, 'R' + id.slice(0, 8), state, done ? new Date() : null, done ? proof : null],
      )
      for (const [e, a] of items)
        await q.query('insert into settlement_item(id,settlement,expense,amount) values($1,$2,$3,$4)', [
          randomUUID(),
          id,
          e,
          a,
        ])
    }
    const E1 = await expense(J1.id, 'Fast Workshop', 1000),
      E2 = await expense(J1.id, 'Fast Workshop', 500)
    await expense(J2.id, 'Corner Tow', 700)
    await expense(J1.id, 'Fast Workshop', 300, 'draft') // not recognised yet
    await expense(J1.id, 'Fast Workshop', 9999, 'approved', 60) // outside the period asked for below
    await settlement('Fast Workshop', 400, 'paid', [[E1, 400]])
    await settlement('Fast Workshop', 200, 'reversed', [[E2, 200]]) // a reversed payment settles nothing
    await settlement('Fast Workshop', 1000, 'paid') // an advance: money out, matched to no expense

    const day = 86400000
    const period = `starts=${encodeURIComponent(new Date(Date.now() - 10 * day).toISOString())}&ends=${encodeURIComponent(new Date(Date.now() + day).toISOString())}`
    const get = (key, u, qs = period) =>
      fetch(`${root}/reports/${key}?${qs}`, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const groups = async (key, u = mgr, qs = period) =>
      Object.fromEntries((await (await get(key, u, qs)).json()).items.map((x) => [x.group, x]))

    // Access and input
    assert.equal((await get('jobs_by_state', null)).status, 401)
    assert.equal((await get('jobs_by_state', nobody)).status, 403)
    assert.equal((await get('jobs_by_state', cust)).status, 403)
    assert.equal((await get('jobs_by_state', reportOnly)).status, 403) // no right to read the jobs it summarises
    assert.equal((await get('secrets', mgr)).status, 404)
    assert.equal((await get('toString', mgr)).status, 404)
    for (const bad of [
      '',
      period.split('&')[0],
      `starts=${encodeURIComponent(new Date(Date.now() + day).toISOString())}&ends=${encodeURIComponent(new Date(Date.now() - day).toISOString())}`,
      `starts=${encodeURIComponent(new Date(Date.now() - 400 * day).toISOString())}&ends=${encodeURIComponent(new Date().toISOString())}`,
      'starts=2026-01-01&ends=2026-02-01',
      period + '&department=nope',
      period + '&bogus=1',
      period + '&limit=0',
    ])
      assert.equal((await get('jobs_by_state', mgr, bad)).status, 400, bad)

    // Jobs by state, within the period only
    const jobsBy = await groups('jobs_by_state')
    assert.deepEqual(Object.keys(jobsBy).sort(), ['active', 'closed'])
    assert.deepEqual(jobsBy.active, { code: 'jobs', unit: 'count', group: 'active', count: 2 })
    assert.equal(jobsBy.closed.count, 1)
    assert.equal(jobsBy.active.signed_amount, undefined)
    // A department keeps the jobs with work of that department; a department manager sees only their own
    assert.equal((await groups('jobs_by_state', mgr, period + '&department=' + dept)).active.count, 1)
    assert.equal((await groups('jobs_by_state', mgr, period + '&department=' + dept)).closed, undefined)
    const own = await groups('jobs_by_state', deptMgr)
    assert.deepEqual(Object.keys(own), ['active'])
    assert.equal(own.active.count, 1)

    // Invoices carry their totals as signed minor units
    const inv = await groups('invoices_by_state')
    assert.deepEqual(inv.issued, {
      code: 'invoices',
      unit: 'EGP_minor',
      group: 'issued',
      count: 2,
      signed_amount: 1500,
    })
    assert.deepEqual([inv.draft.count, inv.draft.signed_amount], [1, 200])
    assert.equal((await groups('invoices_by_state', deptMgr)).issued.count, 1)

    // Overdue comes from recorded due times of open tasks only
    const od = await groups('tasks_overdue')
    assert.deepEqual(od[tag + 'a'], { code: 'overdue_tasks', unit: 'count', group: tag + 'a', count: 2 })
    assert.equal(od[tag + 'b'].count, 1)
    assert.deepEqual(Object.keys(await groups('tasks_overdue', deptMgr)), [tag + 'a'])
    assert.deepEqual(Object.keys(await groups('tasks_overdue', mgr, period + '&department=' + deptB)), [
      tag + 'b',
    ])

    // Reconciliation: what is still owed to each partner, what each job cost, and advances nobody has claimed
    const owed = await groups('payables_outstanding')
    assert.deepEqual(owed['Fast Workshop'], {
      code: 'payable_outstanding',
      unit: 'EGP_minor',
      group: 'Fast Workshop',
      count: 2,
      signed_amount: 1100,
    }) // 600 + 500
    assert.deepEqual(owed['Corner Tow'], {
      code: 'payable_outstanding',
      unit: 'EGP_minor',
      group: 'Corner Tow',
      count: 1,
      signed_amount: 700,
    })
    assert.deepEqual(Object.keys(owed).sort(), ['Corner Tow', 'Fast Workshop'])
    const refOf = async (j) => (await q.query('select ref from job where id=$1', [j.id])).rows[0].ref
    const costs = await groups('job_costs')
    assert.deepEqual(costs[await refOf(J1)], {
      code: 'job_cost',
      unit: 'EGP_minor',
      group: await refOf(J1),
      count: 2,
      signed_amount: 1500,
    })
    assert.equal(costs[await refOf(J2)].signed_amount, 700)
    assert.deepEqual((await groups('advances_unallocated'))['Fast Workshop'], {
      code: 'advance_unallocated',
      unit: 'EGP_minor',
      group: 'Fast Workshop',
      count: 1,
      signed_amount: 1000,
    })
    // A department manager sees the jobs of their department, never an advance, which belongs to no job
    assert.deepEqual(Object.keys(await groups('payables_outstanding', deptMgr)), ['Fast Workshop'])
    assert.equal((await groups('payables_outstanding', deptMgr))['Fast Workshop'].signed_amount, 1100)
    assert.deepEqual(Object.keys(await groups('job_costs', deptMgr)), [await refOf(J1)])
    assert.deepEqual((await (await get('advances_unallocated', deptMgr)).json()).items, [])
    // Seeing reports is not seeing expenses: the read grant of what is summarised is still required
    for (const key of ['payables_outstanding', 'job_costs'])
      assert.equal((await get(key, reportOnly)).status, 403)
    assert.equal((await get('advances_unallocated', reportOnly)).status, 403)

    // Paging by row, a cursor stays on its report and period, and updated_after narrows the rows
    const p1 = await (await get('jobs_by_state', mgr, period + '&limit=1')).json()
    assert.deepEqual(
      p1.items.map((x) => x.group),
      ['active'],
    )
    assert.ok(p1.next_cursor)
    const p2 = await (
      await get('jobs_by_state', mgr, period + '&limit=1&cursor=' + encodeURIComponent(p1.next_cursor))
    ).json()
    assert.deepEqual(
      p2.items.map((x) => x.group),
      ['closed'],
    )
    assert.equal(p2.next_cursor, undefined)
    assert.equal(
      (
        await get(
          'invoices_by_state',
          mgr,
          period + '&limit=1&cursor=' + encodeURIComponent(p1.next_cursor),
        )
      ).status,
      400,
    )
    const since = encodeURIComponent(new Date(Date.now() - 2.5 * day).toISOString())
    assert.deepEqual(
      Object.keys(await groups('jobs_by_state', mgr, period + '&updated_after=' + since)),
      ['active'],
    )
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from settlement_item where settlement=any($1)', [extras.settlements])
    await run('delete from settlement where id=any($1)', [extras.settlements])
    await run('delete from expense where id=any($1)', [extras.expenses])
    await run('delete from asset where id=any($1)', [extras.assets])
    await run('delete from invoice where job=any($1)', [jobs])
    await run('delete from task where department=any($1)', [[dept, deptB]])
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
    await run('delete from role where id=any($1)', [[...roles, taskRole]])
    await run('delete from department where id=any($1)', [[dept, deptB]])
    await q.end().catch(() => {})
  }
})
