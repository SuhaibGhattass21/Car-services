require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('customers: reach, contact, linking and deactivation', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'cu' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    made = [],
    keys = [],
    roles = [],
    L = {
      lookups: [],
      vehicles: [],
      requests: [],
      jobs: [],
      tasks: [],
      cases: [],
      invoices: [],
      payments: [],
      challenges: [],
    }
  let app
  const phone = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
  const account = async (name, kind, grants = []) => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID(),
      customer = randomUUID(),
      ph = phone()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : `${name}-${tag}`,
      kind === 'customer' ? ph : null,
    ])
    if (kind === 'customer')
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,$3,'app',now())`,
        [customer, p, 'Cust ' + name],
      )
    else {
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, base],
      )
      const r = randomUUID()
      roles.push(r)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        r,
        `${name}-${tag}`,
      ])
      for (const [op, scope] of grants)
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
          [randomUUID(), r, op, scope],
        )
      await q.query(
        `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
        [randomUUID(), staff, r],
      )
    }
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, staff, customer, phone: ph }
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
      base,
      tag + 'a',
    ])
    const org = (ops) => ops.map((o) => [o, 'organization'])
    const cs = await account(
      'cs',
      'staff',
      org(['get_customers', 'get_customers_id', 'get_customers_id_contact', 'post_customers']),
    )
    const tech = await account(
      'tech',
      'staff',
      ['get_customers', 'get_customers_id', 'get_customers_id_contact'].map((o) => [o, 'assigned']),
    )
    const sa = await account('sa', 'staff', org(['post_customers_id_deactivate']))
    const nobody = await account('no', 'staff')
    const A = await account('a', 'customer'),
      B = await account('b', 'customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1/customers'
    const call = (path, method, u, body, o = {}) => {
      if (o.key) keys.push(o.key)
      return fetch(root + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(o.key ? { 'idempotency-key': o.key } : {}),
          ...(o.match !== undefined ? { 'if-match': `"${o.match}"` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const refuse = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const ids = async (u, qs = '') => {
      const out = []
      let cursor = ''
      for (;;) {
        const r = await call(`?limit=100${qs}${cursor}`, 'GET', u)
        assert.equal(r.status, 200)
        const x = await r.json()
        out.push(...x.items.map((i) => i.id))
        if (!x.next_cursor) return out
        cursor = '&cursor=' + encodeURIComponent(x.next_cursor)
      }
    }

    // A task on customer A's job, held by the technician.
    const make = await lookup('make'),
      model = await lookup('model', make),
      vehicle = randomUUID()
    L.vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const request = async (owner, state) => {
      const id = randomUUID()
      L.requests.push(id)
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','undecided',$5)`,
        [id, 'R' + randomUUID().slice(0, 12), owner, vehicle, state],
      )
      return id
    }
    const job = async (owner, state, req) => {
      const id = randomUUID()
      L.jobs.push(id)
      await q.query(
        `insert into job(id,ref,request,vehicle,owner,coordinator,state,closed_at) values($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          id,
          'J' + randomUUID().slice(0, 12),
          req,
          vehicle,
          owner,
          cs.staff,
          state,
          ['closed', 'terminated'].includes(state) ? new Date() : null,
        ],
      )
      return id
    }
    const jobA = await job(A.customer, 'active', await request(A.customer, 'confirmed'))
    const rTech = randomUUID()
    roles.push(rTech)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [rTech, 'tk-' + tag])
    const task = randomUUID()
    L.tasks.push(task)
    await q.query(
      `insert into task(id,department,role,job,kind,target_type,target,owner,claimed,state) values($1,$2,$3,$4,'k','t',$5,$6,now(),'claimed')`,
      [task, base, rTech, jobA, randomUUID(), tech.staff],
    )

    // Access.
    assert.equal((await call('', 'GET')).status, 401)
    assert.equal((await call('', 'GET', A)).status, 403)
    assert.equal((await call('', 'GET', nobody)).status, 403)
    assert.equal((await call('/' + A.customer, 'GET', A)).status, 403)
    assert.equal((await call(`/${A.customer}/contact`, 'GET', A)).status, 403)
    assert.equal((await call(`/${A.customer}/contact`, 'GET', nobody)).status, 403)

    // Reach: organization sees all, an assigned technician only the customer on their task.
    const csIds = await ids(cs)
    assert.ok(csIds.includes(A.customer) && csIds.includes(B.customer))
    assert.deepEqual(
      (await ids(tech)).filter((x) => [A.customer, B.customer].includes(x)),
      [A.customer],
    )
    assert.deepEqual(await ids(cs, '&actor=' + A.p), [A.customer])
    assert.deepEqual(await ids(tech, '&actor=' + B.p), [])
    await refuse(await call('?actor=nope', 'GET', cs), 400, 'INVALID_QUERY')
    const one = await call('/' + A.customer, 'GET', tech)
    assert.equal(one.status, 200)
    assert.match(one.headers.get('etag'), /^"\d+"$/)
    assert.equal(one.headers.get('cache-control'), 'no-store')
    const rec = await one.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'actor',
      'created_at',
      'full_name',
      'id',
      'registered_at',
      'source',
      'updated_at',
      'version',
    ])
    assert.equal(rec.actor, A.p)
    assert.equal((await call('/' + B.customer, 'GET', tech)).status, 404)
    assert.equal((await call('/' + randomUUID(), 'GET', cs)).status, 404)
    assert.equal((await call('/not-an-id', 'GET', cs)).status, 400)

    // Contact details need their own grant, follow the same reach, and every read is logged.
    const logged = async () =>
      (
        await q.query(
          `select count(*)::int n from audit_event where action='customer_contact_read' AND target=$1`,
          [A.customer],
        )
      ).rows[0].n
    const c1 = await call(`/${A.customer}/contact`, 'GET', cs)
    assert.equal(c1.status, 200)
    assert.equal(c1.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await c1.json(), { id: A.customer, full_name: 'Cust a', phone: A.phone })
    assert.equal((await call(`/${A.customer}/contact`, 'GET', tech)).status, 200)
    assert.equal(await logged(), 2)
    assert.equal((await call(`/${B.customer}/contact`, 'GET', tech)).status, 404)
    assert.equal((await call(`/${randomUUID()}/contact`, 'GET', cs)).status, 404)
    assert.equal(await logged(), 2, 'a refused read is not logged as a read')
    const au = (
      await q.query(`select actor from audit_event where action='customer_contact_read' AND target=$1`, [
        A.customer,
      ])
    ).rows.map((r) => r.actor)
    assert.deepEqual(au.sort(), [cs.p, tech.p].sort())

    // Linking: only after the customer finished a recent phone code for the same number.
    const challenge = async (o = {}) => {
      const id = randomUUID()
      L.challenges.push(id)
      await q.query(
        `insert into challenge(id,phone,purpose,code_hash,expires_at,attempts,consumed_at)
 values($1,$2,$3,'h',now()+interval '5 minutes',0,$4)`,
        [
          id,
          o.phone ?? A.phone,
          o.purpose ?? 'register',
          o.consumed === null ? null : (o.consumed ?? new Date()),
        ],
      )
      return id
    }
    const link = (u, b, key = randomUUID()) => call('', 'POST', u, b, { key })
    const good = async (o = {}) => ({
      full_name: 'Someone Else',
      phone: A.phone,
      challenge_id: await challenge(),
      ...o,
    })
    assert.equal((await link(null, await good())).status, 401)
    assert.equal((await link(A, await good())).status, 403)
    assert.equal((await link(nobody, await good())).status, 403)
    assert.equal((await call('', 'POST', cs, await good())).status, 400, 'a key is required')
    for (const b of [
      null,
      {},
      { ...(await good()), extra: 1 },
      { ...(await good()), phone: '0100' },
      { ...(await good()), email: 'nope' },
      { ...(await good()), full_name: ' ' },
      { ...(await good()), challenge_id: 'x' },
    ])
      assert.equal((await link(cs, b)).status, 400)
    // Not used, wrong number, wrong purpose, too old.
    await refuse(
      await link(cs, await good({ challenge_id: await challenge({ consumed: null }) })),
      422,
      'OTP_NOT_COMPLETED',
    )
    await refuse(
      await link(cs, await good({ challenge_id: await challenge({ phone: B.phone }) })),
      422,
      'OTP_NOT_COMPLETED',
    )
    await refuse(
      await link(cs, await good({ challenge_id: await challenge({ purpose: 'dispatch' }) })),
      422,
      'OTP_NOT_COMPLETED',
    )
    await refuse(
      await link(
        cs,
        await good({ challenge_id: await challenge({ consumed: new Date(Date.now() - 3 * 3600_000) }) }),
      ),
      422,
      'OTP_NOT_COMPLETED',
    )
    await refuse(await link(cs, await good({ challenge_id: randomUUID() })), 422, 'OTP_NOT_COMPLETED')
    // A finished code for a number nobody registered.
    const stray = phone()
    await refuse(
      await link(cs, await good({ phone: stray, challenge_id: await challenge({ phone: stray }) })),
      422,
      'OTP_NOT_COMPLETED',
    )

    const key = randomUUID(),
      b1 = await good({ email: 'Cust.A@Example.com' })
    const l1 = await link(cs, b1, key)
    assert.equal(l1.status, 200, JSON.stringify(await l1.clone().json()))
    const r1 = await l1.json()
    assert.deepEqual([r1.id, r1.state], [A.customer, 'linked'])
    assert.equal(r1.version, 2, 'the filled email counts as a change')
    assert.equal(
      (await q.query('select email from principal where id=$1', [A.p])).rows[0].email,
      'cust.a@example.com',
    )
    assert.equal(
      (await q.query('select full_name from customer where id=$1', [A.customer])).rows[0].full_name,
      'Cust a',
      'staff cannot rename the customer here',
    )
    assert.deepEqual(await (await link(cs, b1, key)).json(), r1, 'a replay returns the first receipt')
    await refuse(await link(cs, { ...b1, full_name: 'Changed' }, key), 409, 'IDEMPOTENCY_CONFLICT')
    // A second link never replaces an email the customer already has.
    const r2 = await (await link(cs, await good({ email: 'other@example.com' }))).json()
    assert.equal(r2.version, 2)
    assert.equal(
      (await q.query('select email from principal where id=$1', [A.p])).rows[0].email,
      'cust.a@example.com',
    )
    assert.equal(
      (await (await call(`/${A.customer}/contact`, 'GET', cs)).json()).email,
      'cust.a@example.com',
    )
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where action='customer_link' AND target=$1 AND actor=$2`,
          [A.customer, cs.p],
        )
      ).rows[0].n,
      2,
    )

    // Deactivation.
    const resolved = async (c, o = {}) => {
      const id = randomUUID()
      L.cases.push(id)
      await q.query(
        `insert into support_case(id,ref,customer,kind,summary,priority,opened,state) values($1,$2,$3,$4,'s',false,now(),$5)`,
        [
          id,
          'S' + id.slice(0, 12),
          o.customer ?? c.customer,
          o.kind ?? 'deletion',
          o.state ?? 'resolved',
        ],
      )
      return id
    }
    const version = async (c) =>
      (await q.query('select version from customer where id=$1', [c.customer])).rows[0].version
    const deact = async (u, c, body, o = {}) =>
      call(`/${c.customer}/deactivate`, 'POST', u, body, {
        key: o.key ?? randomUUID(),
        match: o.match ?? (await version(c)),
      })
    const stateOf = async (c) =>
      (await q.query('select state from principal where id=$1', [c.p])).rows[0].state
    const D = await account('d', 'customer')
    const caseD = await resolved(D)
    // Only a Super Admin, and only with the right inputs.
    assert.equal((await deact(null, D, { case_id: caseD })).status, 401)
    assert.equal((await deact(D, D, { case_id: caseD })).status, 403)
    assert.equal((await deact(cs, D, { case_id: caseD })).status, 403)
    assert.equal((await deact(nobody, D, { case_id: caseD })).status, 403)
    for (const b of [undefined, null, {}, { case_id: 'x' }, { case_id: caseD, extra: 1 }])
      assert.equal((await deact(sa, D, b)).status, 400)
    assert.equal(
      (await call(`/${D.customer}/deactivate`, 'POST', sa, { case_id: caseD }, { key: randomUUID() }))
        .status,
      400,
    )
    assert.equal(
      (await call(`/${D.customer}/deactivate`, 'POST', sa, { case_id: caseD }, { match: 1 })).status,
      400,
    )
    assert.equal(
      (await deact(sa, { customer: randomUUID() }, { case_id: caseD }, { match: 1 })).status,
      404,
    )
    await refuse(await deact(sa, D, { case_id: caseD }, { match: 99 }), 412, 'STALE_VERSION')
    // The review must exist, be a deletion review for this customer, and be resolved.
    for (const c of [
      randomUUID(),
      await resolved(D, { state: 'open' }),
      await resolved(D, { state: 'review' }),
      await resolved(D, { kind: 'complaint' }),
      await resolved(D, { customer: B.customer }),
    ])
      await refuse(await deact(sa, D, { case_id: c }), 422, 'CASE_NOT_APPROVED')
    assert.equal(await stateOf(D), 'active', 'every refusal left the account alone')

    // Unfinished work, disputes or money block it.
    const blocked = async (name, setup, code) => {
      const c = await account(name, 'customer')
      await setup(c)
      await refuse(await deact(sa, c, { case_id: await resolved(c) }), 422, code)
      assert.equal(await stateOf(c), 'active')
    }
    await blocked('r', (c) => request(c.customer, 'submitted'), 'OPEN_WORK')
    await blocked(
      'j',
      async (c) => job(c.customer, 'active', await request(c.customer, 'cancelled')),
      'OPEN_WORK',
    )
    await blocked('s', (c) => resolved(c, { kind: 'dispute', state: 'open' }), 'OPEN_WORK')
    await blocked(
      'i',
      async (c) => {
        const j = await job(c.customer, 'closed', await request(c.customer, 'cancelled'))
        const id = randomUUID()
        L.invoices.push(id)
        await q.query(
          `insert into invoice(id,ref,revision,job,issued,currency,discount,taxes,total,state) values($1,$2,1,$3,now(),'EGP',0,0,100,'issued')`,
          [id, 'I' + id.slice(0, 12), j],
        )
      },
      'OPEN_BALANCE',
    )
    await blocked(
      'p',
      async (c) => {
        const id = randomUUID()
        L.payments.push(id)
        await q.query(
          `insert into payment(id,request,method,amount,currency,payer,received,state) values($1,$2,'cash',5,'EGP','x',now(),'pending')`,
          [id, await request(c.customer, 'cancelled')],
        )
      },
      'OPEN_BALANCE',
    )
    // Finished work and settled money do not block it.
    const E = await account('e', 'customer')
    await job(E.customer, 'closed', await request(E.customer, 'cancelled'))
    const inv = randomUUID()
    L.invoices.push(inv)
    await q.query(
      `insert into invoice(id,ref,revision,job,issued,currency,discount,taxes,total,state)
 values($1,$2,1,$3,now(),'EGP',0,0,100,'settled')`,
      [inv, 'I' + inv.slice(0, 12), L.jobs.at(-1)],
    )

    // The refusals above spent no key: the same account can still be closed.
    const key2 = randomUUID(),
      v0 = await version(D)
    const d1 = await deact(sa, D, { case_id: caseD }, { key: key2 })
    assert.equal(d1.status, 200, JSON.stringify(await d1.clone().json()))
    const dr = await d1.json()
    assert.deepEqual([dr.id, dr.state, dr.version], [D.customer, 'deactivated', v0 + 1])
    assert.equal(d1.headers.get('etag'), `"${v0 + 1}"`)
    assert.equal(await stateOf(D), 'closed')
    assert.equal(
      (
        await q.query(
          'select count(*)::int n from session_record where actor=$1 AND revoked_at IS NULL',
          [D.p],
        )
      ).rows[0].n,
      0,
    )
    assert.equal(
      (await q.query('select count(*)::int n from customer where id=$1', [D.customer])).rows[0].n,
      1,
      'the profile stays as history',
    )
    const dau = (
      await q.query(
        `select actor,before_data,after_data from audit_event where action='customer_deactivate' AND target=$1`,
        [D.customer],
      )
    ).rows
    assert.equal(dau.length, 1)
    assert.deepEqual(
      [dau[0].actor, dau[0].before_data.state, dau[0].after_data.state],
      [sa.p, 'active', 'closed'],
    )
    assert.equal((await call('/' + D.customer, 'GET', D)).status, 401, 'the old session no longer works')
    assert.deepEqual(
      await (await deact(sa, D, { case_id: caseD }, { key: key2, match: v0 })).json(),
      dr,
      'a replay returns the first receipt',
    )
    await refuse(await deact(sa, D, { case_id: caseD }), 409, 'CUSTOMER_INACTIVE')
    // A closed account cannot be linked again.
    const gone = await good({ phone: D.phone, challenge_id: await challenge({ phone: D.phone }) })
    await refuse(await link(cs, gone), 409, 'CUSTOMER_INACTIVE')
    // And a customer without blockers can be closed too.
    assert.equal((await deact(sa, E, { case_id: await resolved(E) })).status, 200)
    assert.equal(await stateOf(E), 'closed')
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const cust = (
      await q.query('select id from customer where actor=any($1)', [made]).catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where actor=any($1) OR target=any($2)', [made, cust])
    await run('delete from payment where id=any($1)', [L.payments])
    await run('delete from invoice where id=any($1)', [L.invoices])
    await run('delete from support_case where id=any($1)', [L.cases])
    await run('delete from task where id=any($1)', [L.tasks])
    await run('delete from job where id=any($1)', [L.jobs])
    await run('delete from request where id=any($1)', [L.requests])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from challenge where id=any($1)', [L.challenges])
    await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from department where id=$1', [base])
    await q.end().catch(() => {})
  }
})
