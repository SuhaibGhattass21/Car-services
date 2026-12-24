require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('settlements: match, approve, pay and reverse partner payments', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'fs' + randomBytes(4).toString('hex'),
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
    expenses = [],
    exceptions = [],
    cats = []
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
    const FIN = ['get_settlements', 'get_settlements_id', 'post_settlements', 'post_settlements_id_pay'],
      MGR = [
        'get_settlements',
        'get_settlements_id',
        'post_settlements_id_approve',
        'post_settlements_id_reverse',
        'post_exception_records',
      ]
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
    const cat = await lookup('expense_category')
    cats.push(cat)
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
      P2 = await provider(),
      PX = await provider(false)
    const expense = async (prov, payee, amount, state = 'approved') => {
      const id = randomUUID()
      expenses.push(id)
      await q.query(
        `insert into expense(id,provider,payee,category,amount,incurred,state) values($1,$2,$3,$4,$5,now(),$6)`,
        [id, prov, payee, cat, amount, state],
      )
      return id
    }
    const E1 = await expense(P, 'Fast Workshop', 10000),
      E2 = await expense(P, 'Fast Workshop', 5000, 'draft'),
      E3 = await expense(P2, 'Other Partner', 5000),
      E4 = await expense(P, 'Fast Workshop', 3000),
      E5 = await expense(null, 'Corner Tow', 2000)
    const asset = async (owner, state = 'clean') => {
      const id = randomUUID()
      assets.push(id)
      await q.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'application/pdf',10,'c',$4)`,
        [id, owner, 'k-' + id + tag, state],
      )
      return id
    }
    const proof = await asset(fin.p),
      dirty = await asset(fin.p, 'quarantined'),
      foreign = await asset(cust.p),
      reversalProof = await asset(mgr.p)
    const exception = async (target, state = 'applied', action = 'reverse_settlement', revision = 3) => {
      const id = randomUUID()
      exceptions.push(id)
      await q.query(
        `insert into exception_record(id,target_type,target,revision,action,requester,reason,state)
 values($1,'settlement',$2,$5,$6,$3,'r',$4)`,
        [id, target, fin.id, state, revision, action],
      )
      return id
    }

    const call = (path, u, o = {}) => {
      const key = o.key ?? (o.method === 'POST' ? randomUUID() : null)
      if (key) keys.push(key)
      return fetch(root + '/settlements' + path, {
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
    const act = (id, what, body, match, u, key) =>
      call('/' + id + '/' + what, u, { method: 'POST', body, match, key })
    const approve = (id, match, u = mgr, key) => act(id, 'approve', undefined, match, u, key)
    const pay = (id, body, match, u = fin, key) => act(id, 'pay', body, match, u, key)
    const refused = async (r, status, c) => {
      assert.equal(r.status, status, c)
      assert.equal((await r.json()).code, c)
    }
    const row = async (id) => (await q.query('select * from settlement where id=$1', [id])).rows[0]
    const base = {
      provider: P,
      payee: 'Fast Workshop',
      amount: 15000,
      method: 'transfer',
      reference: 'TR-1',
    }
    const paidAt = new Date(Date.now() - 3600000).toISOString()

    // Access and input
    assert.equal((await create(base, null)).status, 401)
    assert.equal((await create(base, nobody)).status, 403)
    assert.equal((await create(base, cust)).status, 403)
    assert.equal((await create(base, mgr)).status, 403)
    for (const bad of [
      {},
      { ...base, amount: 0 },
      { ...base, amount: 1.5 },
      { ...base, method: ' ' },
      { ...base, reference: undefined },
      { ...base, extra: 1 },
      {
        ...base,
        items: [
          { expense: E1, amount: 5 },
          { expense: E1, amount: 5 },
        ],
      },
      { ...base, items: [{ expense: E1, amount: 15001 }] },
      { ...base, items: [{ expense: 'no', amount: 5 }] },
      { ...base, items: [{ expense: E1, amount: 5, extra: 1 }] },
    ])
      assert.equal((await create(bad)).status, 400, JSON.stringify(bad))
    assert.equal((await create(base, fin, '')).status, 400)
    // Only recognised cost of this payee is matched
    await refused(await create({ ...base, provider: PX }), 422, 'INVALID_PROVIDER')
    await refused(
      await create({ ...base, items: [{ expense: E2, amount: 100 }] }),
      422,
      'INVALID_EXPENSE',
    )
    await refused(
      await create({ ...base, items: [{ expense: E3, amount: 100 }] }),
      422,
      'INVALID_EXPENSE',
    )
    await refused(
      await create({ ...base, items: [{ expense: randomUUID(), amount: 100 }] }),
      422,
      'INVALID_EXPENSE',
    )
    await refused(
      await create({ ...base, amount: 20000, items: [{ expense: E1, amount: 10001 }] }),
      409,
      'OVER_SETTLED',
    )
    assert.equal(
      (await q.query('select count(*)::int n from settlement where provider=$1', [P])).rows[0].n,
      0,
    )

    // A payment settles part of an expense; the payable falls with each one
    const k = randomUUID()
    const body1 = { ...base, items: [{ expense: E1, amount: 6000 }] }
    const r1 = await create(body1, fin, k)
    assert.equal(r1.status, 201)
    const s1 = await r1.json()
    assert.equal(s1.state, 'pending')
    assert.equal((await (await create(body1, fin, k)).json()).id, s1.id)
    const items = (
      await q.query('select expense,amount::int amount from settlement_item where settlement=$1', [
        s1.id,
      ])
    ).rows
    assert.deepEqual(items, [{ expense: E1, amount: 6000 }])
    await refused(await create(body1), 409, 'DUPLICATE_SETTLEMENT')
    const s2 = await (
      await create({ ...base, amount: 4000, reference: 'TR-2', items: [{ expense: E1, amount: 4000 }] })
    ).json()
    await refused(
      await create({ ...base, amount: 5, reference: 'TR-3', items: [{ expense: E1, amount: 1 }] }),
      409,
      'OVER_SETTLED',
    )
    // Matching by payee name when there is no provider
    const sNoProv = await create({
      payee: 'corner tow',
      amount: 2000,
      method: 'cash',
      reference: 'C-1',
      items: [{ expense: E5, amount: 2000 }],
    })
    assert.equal(sNoProv.status, 201)

    // Reading
    const rd = await call('/' + s1.id, fin)
    assert.equal(rd.status, 200)
    const b = await rd.json()
    assert.equal(b.amount, 15000)
    assert.equal(b.paid_at, undefined)
    assert.equal(rd.headers.get('etag'), '"1"')
    assert.equal((await call('/' + s1.id, lim)).status, 404)
    assert.equal((await call('/' + s1.id, nobody)).status, 403)
    assert.equal((await call('/nope', fin)).status, 400)
    assert.deepEqual(
      (await (await call('?state=pending&provider=' + P, fin)).json()).items.map((x) => x.id).sort(),
      [s1.id, s2.id].sort(),
    )
    assert.equal((await (await call('?provider=' + P, lim)).json()).items.length, 0)
    assert.equal((await call('?state=nope', fin)).status, 400)

    // Approve: a manager, with matched obligations or a named advance
    assert.equal((await approve(s1.id, 1, fin)).status, 403)
    assert.equal((await approve(s1.id, null)).status, 400)
    await refused(await approve(s1.id, 9), 412, 'STALE_VERSION')
    assert.equal((await (await approve(s1.id, 1)).json()).state, 'approved')
    await refused(await approve(s1.id, 2), 409, 'NOT_PENDING')
    const adv = await (
      await create({ payee: 'Anyone', amount: 500, method: 'cash', reference: 'ADV-1' })
    ).json()
    await refused(await approve(adv.id, 1), 409, 'ADVANCE_NEEDS_PROVIDER')
    const adv2 = await (
      await create({
        provider: P2,
        payee: 'Other Partner',
        amount: 800,
        method: 'transfer',
        reference: 'ADV-2',
      })
    ).json()
    assert.equal((await approve(adv2.id, 1)).status, 200) // an advance is approved on its own, unallocated
    const s6 = await (
      await create({ ...base, amount: 3000, reference: 'TR-6', items: [{ expense: E4, amount: 3000 }] })
    ).json()
    await q.query(`update expense set state='void' where id=$1`, [E4])
    await refused(await approve(s6.id, 1), 409, 'OBLIGATION_CHANGED')

    // Pay: a manager's approval first, a clean proof of yours, a real time, once
    await refused(await pay(s2.id, { proof, paid_at: paidAt }, 1), 409, 'NOT_APPROVED')
    assert.equal((await pay(s1.id, { proof, paid_at: paidAt }, 2, mgr)).status, 403)
    assert.equal((await pay(s1.id, { proof }, 2)).status, 400)
    assert.equal((await pay(s1.id, { proof, paid_at: '2026-01-01' }, 2)).status, 400)
    await refused(await pay(s1.id, { proof, paid_at: paidAt }, 9), 412, 'STALE_VERSION')
    await refused(await pay(s1.id, { proof: dirty, paid_at: paidAt }, 2), 422, 'INVALID_ASSET')
    await refused(await pay(s1.id, { proof: foreign, paid_at: paidAt }, 2), 422, 'INVALID_ASSET')
    await refused(
      await pay(s1.id, { proof, paid_at: new Date(Date.now() + 86400000).toISOString() }, 2),
      422,
      'PAID_IN_FUTURE',
    )
    const pk = randomUUID()
    const pd = await pay(s1.id, { proof, paid_at: paidAt }, 2, fin, pk)
    assert.equal(pd.status, 200)
    assert.equal((await pd.json()).state, 'paid')
    assert.equal((await (await pay(s1.id, { proof, paid_at: paidAt }, 2, fin, pk)).json()).version, 3) // a retry pays nothing twice
    await refused(await pay(s1.id, { proof, paid_at: paidAt }, 3), 409, 'NOT_APPROVED')
    const paid = await row(s1.id)
    assert.deepEqual([paid.state, paid.proof], ['paid', proof])
    assert.equal(paid.paid_at.toISOString(), paidAt)

    // Reverse: a manager, an applied D04 exception for this settlement, proof; the original stays
    const body = {
      exception_id: randomUUID(),
      proof: reversalProof,
      reason: 'Paid to the wrong account',
    }
    await refused(
      await act(s2.id, 'reverse', { ...body, exception_id: await exception(s2.id) }, 1, mgr),
      409,
      'NOT_PAID',
    )
    assert.equal((await act(s1.id, 'reverse', body, 3, fin)).status, 403)
    assert.equal((await act(s1.id, 'reverse', { ...body, reason: ' ' }, 3, mgr)).status, 400)
    await refused(await act(s1.id, 'reverse', body, 3, mgr), 403, 'EXCEPTION_REQUIRED')
    await refused(
      await act(s1.id, 'reverse', { ...body, exception_id: await exception(randomUUID()) }, 3, mgr),
      403,
      'EXCEPTION_REQUIRED',
    )
    // Another action, or a settlement that changed after the request, is not this authorization.
    await refused(
      await act(
        s1.id,
        'reverse',
        { ...body, exception_id: await exception(s1.id, 'applied', 'refund') },
        3,
        mgr,
      ),
      403,
      'EXCEPTION_REQUIRED',
    )
    await refused(
      await act(
        s1.id,
        'reverse',
        { ...body, exception_id: await exception(s1.id, 'applied', 'reverse_settlement', 2) },
        3,
        mgr,
      ),
      409,
      'STALE_EXCEPTION',
    )
    // A real exception for a settlement can be asked for through the API, at the settlement's revision
    const ask = (revision) =>
      fetch(root + '/exception-records', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + mgr.token,
          'idempotency-key': randomUUID(),
        },
        body: JSON.stringify({
          target_type: 'settlement',
          target: s1.id,
          revision,
          action: 'reverse_settlement',
          reason: 'Paid to the wrong account',
        }),
      })
    const asked = await ask(3)
    assert.equal(asked.status, 200)
    const askedId = (await asked.json()).id
    exceptions.push(askedId)
    assert.deepEqual(
      (await q.query('select state,action,target_type from exception_record where id=$1', [askedId]))
        .rows,
      [{ state: 'pending', action: 'reverse_settlement', target_type: 'settlement' }],
    )
    assert.notEqual((await ask(2)).status, 200)
    // Pending until two independent votes apply it, so it cannot authorize a reversal yet
    await refused(
      await act(s1.id, 'reverse', { ...body, exception_id: askedId }, 3, mgr),
      403,
      'EXCEPTION_REQUIRED',
    )
    const ex = await exception(s1.id)
    await refused(
      await act(s1.id, 'reverse', { ...body, exception_id: ex, proof: proof }, 3, mgr),
      422,
      'INVALID_ASSET',
    )
    await refused(
      await act(s1.id, 'reverse', { ...body, exception_id: ex }, 9, mgr),
      412,
      'STALE_VERSION',
    )
    const rv = await act(s1.id, 'reverse', { ...body, exception_id: ex }, 3, mgr)
    assert.equal(rv.status, 200)
    assert.equal((await rv.json()).state, 'reversed')
    const after = await row(s1.id)
    assert.deepEqual(
      [after.state, after.proof, after.paid_at.toISOString()],
      ['reversed', proof, paidAt],
    )
    assert.equal(
      (await q.query('select state from exception_record where id=$1', [ex])).rows[0].state,
      'applied',
    )
    assert.equal(
      (
        await q.query(`select count(*)::int n from attachment where target=$1 and asset=$2`, [
          s1.id,
          reversalProof,
        ])
      ).rows[0].n,
      1,
    )
    // The reversed payment frees its expense; the same exception cannot be used again
    await refused(await act(s1.id, 'reverse', { ...body, exception_id: ex }, 4, mgr), 409, 'NOT_PAID')
    assert.equal(
      (
        await create({
          ...base,
          amount: 6000,
          reference: 'TR-1',
          items: [{ expense: E1, amount: 6000 }],
        })
      ).status,
      201,
    )
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const sets = `(select id from settlement where provider=any($1) or payee in ('Anyone','corner tow'))`
    await run(`delete from attachment where target in ${sets}`, [providers])
    await run(`delete from audit_event where target in ${sets}`, [providers])
    await run(`delete from settlement_item where settlement in ${sets}`, [providers])
    await run(`delete from settlement where id in ${sets}`, [providers])
    await run('delete from exception_record where id=any($1)', [exceptions])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from expense where id=any($1)', [expenses])
    await run('delete from dedup where key=any($1)', [keys])
    if (app) await app.close().catch(() => {})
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
