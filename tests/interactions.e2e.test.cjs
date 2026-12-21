require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('interactions: CRM log, visibility and follow-ups', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'ix' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    other = randomUUID(),
    made = [],
    keys = [],
    roles = [],
    L = { lookups: [], vehicles: [], requests: [], jobs: [], tasks: [], interactions: [] }
  let app
  const account = async (name, kind, grants = [], dept = base) => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID(),
      customer = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : `${name}-${tag}`,
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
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
        [staff, p, 'E' + name + tag, dept],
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
    return { p, token, staff, customer }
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
    for (const [d, c] of [
      [base, 'a'],
      [other, 'b'],
    ])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [d, tag + c],
      )
    const ALL = [
      'get_interactions',
      'post_interactions',
      'get_interactions_id',
      'post_interactions_id_complete',
    ]
    const grant = (scope, ops = ALL) => ops.map((o) => [o, scope])
    const cs = await account('cs', 'staff', grant('organization'))
    const tech = await account('tech', 'staff', grant('assigned', ALL.slice(0, 3)))
    const dm = await account('dm', 'staff', grant('department'))
    const outsider = await account('out', 'staff', grant('department'), other)
    const nobody = await account('no', 'staff')
    const A = await account('a', 'customer'),
      B = await account('b', 'customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1/interactions'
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
    const request = async (owner, state = 'confirmed') => {
      const id = randomUUID()
      L.requests.push(id)
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','undecided',$5)`,
        [id, 'R' + randomUUID().slice(0, 12), owner, L.vehicles[0], state],
      )
      return id
    }
    const make = await lookup('make'),
      model = await lookup('model', make),
      vehicle = randomUUID()
    L.vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const reqA = await request(A.customer),
      reqB = await request(B.customer),
      jobA = randomUUID(),
      jobB = randomUUID()
    for (const [j, r, c] of [
      [jobA, reqA, A.customer],
      [jobB, reqB, B.customer],
    ]) {
      L.jobs.push(j)
      await q.query(
        `insert into job(id,ref,request,vehicle,owner,coordinator,state) values($1,$2,$3,$4,$5,$6,'active')`,
        [j, 'J' + randomUUID().slice(0, 12), r, vehicle, c, cs.staff],
      )
    }
    // The technician holds a task on customer A's job.
    const rTech = randomUUID()
    roles.push(rTech)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [rTech, 'tk-' + tag])
    const task = randomUUID()
    L.tasks.push(task)
    await q.query(
      `insert into task(id,department,role,job,kind,target_type,target,owner,claimed,state) values($1,$2,$3,$4,'k','t',$5,$6,now(),'claimed')`,
      [task, base, rTech, jobA, randomUUID(), tech.staff],
    )

    const hour = 3600_000
    const body = (o = {}) => ({
      customer: A.customer,
      channel: 'phone',
      direction: 'inbound',
      occurred: new Date(Date.now() - hour).toISOString(),
      summary: 'Asked about the quote',
      outcome: 'Will call back',
      visibility: 'team',
      ...o,
    })
    const add = (u, b, key = randomUUID()) => call('', 'POST', u, b, { key })
    const made1 = async (u, b) => {
      const r = await add(u, b)
      assert.equal(r.status, 200, JSON.stringify(await r.clone().json()))
      const x = await r.json()
      L.interactions.push(x.id)
      return x
    }

    // Access.
    assert.equal((await call('', 'GET')).status, 401)
    assert.equal((await add(null, body())).status, 401)
    for (const u of [A, nobody]) {
      assert.equal((await call('', 'GET', u)).status, 403)
      assert.equal((await add(u, body())).status, 403)
      assert.equal((await call('/' + randomUUID(), 'GET', u)).status, 403)
      assert.equal(
        (
          await call(
            `/${randomUUID()}/complete`,
            'POST',
            u,
            { outcome: 'x' },
            { key: randomUUID(), match: 1 },
          )
        ).status,
        403,
      )
    }
    assert.equal((await call('', 'POST', cs, body())).status, 400, 'a key is required')

    // Validation.
    const later = new Date(Date.now() + 24 * hour).toISOString()
    for (const b of [
      null,
      {},
      body({ extra: 1 }),
      body({ customer: undefined }),
      body({ channel: 'sms' }),
      body({ direction: 'sideways' }),
      body({ visibility: 'public' }),
      body({ summary: ' ' }),
      body({ summary: 'x'.repeat(2001) }),
      body({ outcome: '' }),
      body({ occurred: 'yesterday' }),
      body({ customer: 'nope' }),
      body({ follow_up: new Date(Date.now() - 2 * hour).toISOString() }),
    ])
      assert.equal((await add(cs, b)).status, 400, JSON.stringify(b))

    // Links must exist and belong together.
    await refuse(await add(cs, body({ customer: randomUUID() })), 422, 'INVALID_REFERENCE')
    await refuse(
      await add(cs, body({ customer: undefined, request: randomUUID() })),
      422,
      'INVALID_REFERENCE',
    )
    await refuse(
      await add(cs, body({ customer: undefined, job: randomUUID() })),
      422,
      'INVALID_REFERENCE',
    )
    await refuse(await add(cs, body({ customer: B.customer, request: reqA })), 422, 'MISMATCHED_LINKS')
    await refuse(await add(cs, body({ customer: A.customer, job: jobB })), 422, 'MISMATCHED_LINKS')
    await refuse(
      await add(cs, body({ customer: undefined, request: reqA, job: jobB })),
      422,
      'MISMATCHED_LINKS',
    )
    await refuse(
      await add(cs, body({ occurred: new Date(Date.now() + hour).toISOString() })),
      422,
      'INVALID_OCCURRED',
    )

    // Logging a call.
    const key = randomUUID(),
      b1 = body({ follow_up: later, request: reqA, job: jobA, visibility: 'team' })
    const r1 = await add(cs, b1, key)
    assert.equal(r1.status, 200)
    const t1 = await r1.json()
    L.interactions.push(t1.id)
    assert.deepEqual([t1.version, t1.state], [1, 'logged'])
    assert.deepEqual(await (await add(cs, b1, key)).json(), t1, 'a replay returns the first receipt')
    await refuse(await add(cs, { ...b1, summary: 'different' }, key), 409, 'IDEMPOTENCY_CONFLICT')
    assert.equal(
      (await q.query('select count(*)::int n from interaction where id=$1', [t1.id])).rows[0].n,
      1,
    )
    const one = await call('/' + t1.id, 'GET', cs)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    assert.equal(one.headers.get('cache-control'), 'no-store')
    const rec = await one.json()
    assert.equal(rec.agent, cs.staff)
    assert.deepEqual(
      [rec.customer, rec.request, rec.job, rec.channel, rec.direction, rec.visibility, rec.summary],
      [A.customer, reqA, jobA, 'phone', 'inbound', 'team', 'Asked about the quote'],
    )
    assert.equal(rec.completed, undefined)
    assert.equal(new Date(rec.follow_up).toISOString(), later)
    const plain = await made1(
      cs,
      body({ customer: B.customer, channel: 'whatsapp', direction: 'outbound' }),
    )
    assert.equal((await (await call('/' + plain.id, 'GET', cs)).json()).follow_up, undefined)
    const rel = await made1(cs, body({ visibility: 'related', summary: 'Related note' }))
    // The log keeps no summary text.
    const au = (
      await q.query(
        `select after_data from audit_event where action='interaction_create' AND target=$1`,
        [t1.id],
      )
    ).rows
    assert.equal(au.length, 1)
    assert.ok(!JSON.stringify(au[0].after_data).includes('quote'))

    // Visibility. Organization sees everything.
    const all = await ids(cs)
    for (const x of [t1.id, plain.id, rel.id]) assert.ok(all.includes(x))
    assert.deepEqual(await ids(cs, '&customer=' + B.customer), [plain.id])
    assert.deepEqual((await ids(cs, '&agent=' + cs.staff)).sort(), [t1.id, plain.id, rel.id].sort())
    assert.deepEqual(await ids(cs, '&job=' + jobA), [t1.id])
    assert.deepEqual(await ids(cs, '&request=' + reqA), [t1.id])
    await refuse(await call('?agent=nope', 'GET', cs), 400, 'INVALID_QUERY')
    // A team entry stays with the team. A related one reaches whoever holds a task on that customer.
    assert.deepEqual(
      (await ids(tech)).filter((x) => L.interactions.includes(x)),
      [rel.id],
    )
    assert.equal((await call('/' + rel.id, 'GET', tech)).status, 200)
    assert.equal((await call('/' + t1.id, 'GET', tech)).status, 404)
    assert.equal((await call('/' + plain.id, 'GET', tech)).status, 404)
    // The department sees its own team's entries, another department sees none.
    assert.deepEqual(
      (await ids(dm)).filter((x) => L.interactions.includes(x)).sort(),
      [t1.id, plain.id, rel.id].sort(),
    )
    assert.deepEqual(
      (await ids(outsider)).filter((x) => L.interactions.includes(x)),
      [],
    )
    assert.equal((await call('/' + t1.id, 'GET', outsider)).status, 404)
    assert.equal((await call('/' + randomUUID(), 'GET', cs)).status, 404)
    assert.equal((await call('/nope', 'GET', cs)).status, 400)
    // An agent always sees their own entries.
    const mine = await made1(tech, body({ summary: 'Tech note' }))
    assert.ok((await ids(tech)).includes(mine.id))
    assert.equal((await call('/' + mine.id, 'GET', tech)).status, 200)
    assert.equal((await (await call('/' + mine.id, 'GET', cs)).json()).agent, tech.staff)
    // A narrower grant can log only about customers it reaches.
    await refuse(await add(tech, body({ customer: B.customer })), 422, 'INVALID_REFERENCE')
    await refuse(await add(tech, body({ customer: undefined, job: jobB })), 422, 'INVALID_REFERENCE')
    assert.equal((await add(tech, body({ customer: undefined, request: reqA }))).status, 200)
    // Paging follows the cursor and is bound to its filters.
    const p1 = await (await call('?limit=1', 'GET', cs)).json()
    assert.ok(p1.next_cursor)
    assert.equal(
      (await call('?limit=1&cursor=' + encodeURIComponent(p1.next_cursor), 'GET', cs)).status,
      200,
    )
    assert.equal(
      (
        await call(
          `?limit=1&customer=${B.customer}&cursor=` + encodeURIComponent(p1.next_cursor),
          'GET',
          cs,
        )
      ).status,
      400,
    )

    // Closing a follow-up.
    const done = (u, id, b, o = {}) =>
      call(`/${id}/complete`, 'POST', u, b, { key: o.key ?? randomUUID(), match: o.match ?? 1 })
    assert.equal((await done(tech, t1.id, { outcome: 'x' })).status, 403, 'no complete grant')
    for (const b of [
      undefined,
      null,
      {},
      { outcome: ' ' },
      { outcome: 'x', extra: 1 },
      { outcome: 'x'.repeat(501) },
    ])
      assert.equal((await done(cs, t1.id, b)).status, 400)
    assert.equal(
      (await call(`/${t1.id}/complete`, 'POST', cs, { outcome: 'x' }, { match: 1 })).status,
      400,
    )
    assert.equal(
      (await call(`/${t1.id}/complete`, 'POST', cs, { outcome: 'x' }, { key: randomUUID() })).status,
      400,
    )
    assert.equal((await done(cs, randomUUID(), { outcome: 'x' })).status, 404)
    assert.equal(
      (await done(outsider, t1.id, { outcome: 'x' })).status,
      404,
      'out of reach looks absent',
    )
    await refuse(await done(cs, plain.id, { outcome: 'x' }), 422, 'NO_FOLLOW_UP')
    const ck = randomUUID()
    await refuse(
      await done(cs, t1.id, { outcome: 'Called back' }, { key: ck, match: 9 }),
      412,
      'STALE_VERSION',
    )
    const c1 = await done(cs, t1.id, { outcome: 'Called back, quote accepted' }, { key: ck })
    assert.equal(c1.status, 200, JSON.stringify(await c1.clone().json()))
    const cr = await c1.json()
    assert.deepEqual([cr.id, cr.version, cr.state], [t1.id, 2, 'completed'])
    assert.equal(c1.headers.get('etag'), '"2"')
    const after = await (await call('/' + t1.id, 'GET', cs)).json()
    assert.equal(after.outcome, 'Called back, quote accepted')
    assert.ok(after.completed && after.version === 2)
    assert.deepEqual(
      await (await done(cs, t1.id, { outcome: 'Called back, quote accepted' }, { key: ck })).json(),
      cr,
    )
    await refuse(await done(cs, t1.id, { outcome: 'again' }, { match: 2 }), 409, 'ALREADY_COMPLETED')
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where action='interaction_complete' AND target=$1`,
          [t1.id],
        )
      ).rows[0].n,
      1,
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const mine = (
      await q
        .query('select id from interaction where agent in (select id from staff where actor=any($1))', [
          made,
        ])
        .catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where actor=any($1) OR target=any($2)', [made, mine])
    await run('delete from interaction where id=any($1)', [mine])
    await run('delete from task where id=any($1)', [L.tasks])
    await run('delete from job where id=any($1)', [L.jobs])
    await run('delete from request where id=any($1)', [L.requests])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from department where id=any($1)', [[base, other]])
    await q.end().catch(() => {})
  }
})
