require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash, codeDigest } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('me phone: a customer moves to a new number, proving both', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'mp' + randomBytes(4).toString('hex'),
    made = [],
    keys = [],
    dept = randomUUID(),
    chs = [],
    extra = []
  let app
  const phone = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
  const session = async (p) => {
    const token = randomBytes(32).toString('base64url')
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return token
  }
  const account = async (kind = 'customer') => {
    const p = randomUUID(),
      customer = randomUUID(),
      ph = phone()
    made.push(p)
    await q.query(
      `insert into principal(id,kind,login,phone,state,verified_at) values($1,$2,$3,$4,'active',now())`,
      [p, kind, kind === 'customer' ? null : 'st-' + tag, kind === 'customer' ? ph : null],
    )
    if (kind === 'customer')
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
        [customer, p],
      )
    if (kind === 'staff') {
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [dept, tag],
      )
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [randomUUID(), p, 'E' + tag, dept],
      )
    }
    return { p, customer, phone: ph, token: await session(p) }
  }
  // A code is a digest of the challenge id and the code itself.
  const challenge = async (o) => {
    const id = randomUUID(),
      code = o.code ?? '123456'
    chs.push(id)
    await q.query(
      `insert into challenge(id,actor,phone,purpose,code_hash,expires_at,attempts,consumed_at)
 values($1,$2,$3,$4,$5,now()+($6::int*interval '1 minute'),$7,$8)`,
      [
        id,
        o.actor ?? null,
        o.phone,
        o.purpose,
        codeDigest(id, code),
        o.minutes ?? 5,
        o.attempts ?? 0,
        o.consumed ?? null,
      ],
    )
    return { id, code }
  }
  try {
    await q.connect()
    const a = await account(),
      b = await account(),
      staff = await account('staff')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/me/phone'
    const call = (u, body, key) => {
      if (key) keys.push(key)
      return fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + (u.token ?? u) } : {}),
          ...(key ? { 'idempotency-key': key } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const refuse = async (r, status, code) => {
      const x = await r.json()
      assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
    }
    const newOne = phone()
    // A fresh pair of codes: step-up on the current number, registration on the new one.
    const pair = async (o = {}) => {
      const old = await challenge({ actor: a.p, phone: a.phone, purpose: 'step_up', ...o.old })
      const nw = await challenge({ phone: o.to ?? newOne, purpose: 'register', ...o.new })
      return {
        new_phone: o.to ?? newOne,
        old_challenge: old.id,
        old_code: old.code,
        new_challenge: nw.id,
        new_code: nw.code,
        ...o.body,
      }
    }
    const state = async () =>
      (await q.query('select phone,version from principal where id=$1', [a.p])).rows[0]
    const used = async (ids) =>
      (
        await q.query(
          'select count(*)::int n from challenge where id=any($1) AND consumed_at IS NOT NULL',
          [ids],
        )
      ).rows[0].n
    const live = async () =>
      (
        await q.query(
          'select count(*)::int n from session_record where actor=$1 AND revoked_at IS NULL',
          [a.p],
        )
      ).rows[0].n

    // Access and shape.
    const good = await pair()
    assert.equal((await call(null, good, randomUUID())).status, 401)
    assert.equal((await call(staff, good, randomUUID())).status, 403)
    assert.equal((await call(a, good)).status, 400, 'a key is required')
    for (const b of [
      undefined,
      null,
      {},
      { ...good, extra: 1 },
      { ...good, new_phone: '0100' },
      { ...good, old_code: '' },
      { ...good, new_challenge: 'x' },
      { ...good, new_challenge: good.old_challenge },
    ])
      assert.equal((await call(a, b, randomUUID())).status, 400, JSON.stringify(b))
    assert.equal((await state()).phone, a.phone)

    // Codes that do not qualify all look the same, and nothing changes.
    const other = await challenge({ actor: b.p, phone: b.phone, purpose: 'step_up' })
    const bad = [
      { ...good, old_challenge: randomUUID() },
      { ...good, new_challenge: randomUUID() },
      await pair({ old: { purpose: 'register' } }),
      await pair({ old: { actor: b.p } }),
      { ...(await pair()), old_challenge: other.id, old_code: other.code },
      await pair({ old: { phone: b.phone } }),
      await pair({ new: { purpose: 'login' } }),
      await pair({ new: { phone: phone() } }),
      await pair({ old: { minutes: -1 } }),
      await pair({ new: { minutes: -1 } }),
      await pair({ old: { consumed: new Date() } }),
      await pair({ new: { consumed: new Date() } }),
      await pair({ old: { attempts: 5 } }),
      await pair({ new: { attempts: 5 } }),
    ]
    for (const b2 of bad) await refuse(await call(a, b2, randomUUID()), 401, 'INVALID_CODE')
    assert.equal((await state()).phone, a.phone)
    assert.equal(await live(), 1)

    // A wrong code burns an attempt, and five burns lock the challenge even for the right code.
    const w = await pair()
    for (let n = 1; n <= 5; n++) {
      await refuse(await call(a, { ...w, old_code: '000000' }, randomUUID()), 401, 'INVALID_CODE')
      assert.equal(
        (await q.query('select attempts from challenge where id=$1', [w.old_challenge])).rows[0]
          .attempts,
        n,
      )
    }
    await refuse(await call(a, w, randomUUID()), 401, 'INVALID_CODE')
    const w2 = await pair()
    await refuse(await call(a, { ...w2, new_code: '000000' }, randomUUID()), 401, 'INVALID_CODE')
    assert.equal(
      (await q.query('select attempts from challenge where id=$1', [w2.new_challenge])).rows[0].attempts,
      1,
    )
    assert.equal(
      (await q.query('select attempts from challenge where id=$1', [w2.old_challenge])).rows[0].attempts,
      0,
    )

    // The same number, or one that is registered, is refused, and spends nothing.
    const same = await pair({ to: a.phone })
    await refuse(await call(a, same, randomUUID()), 422, 'SAME_PHONE')
    const taken = await pair({ to: b.phone })
    const tk = randomUUID()
    await refuse(await call(a, taken, tk), 409, 'PHONE_REGISTERED')
    assert.equal(await used([taken.old_challenge, taken.new_challenge, same.old_challenge]), 0)
    assert.equal((await state()).phone, a.phone)
    assert.equal(await live(), 1)

    // The change.
    const second = await session(a.p)
    assert.equal(await live(), 2)
    const key = randomUUID(),
      v0 = (await state()).version
    const ok = await pair()
    const r = await call(a, ok, key)
    assert.equal(r.status, 200, JSON.stringify(await r.clone().json()))
    const rec = await r.json()
    assert.deepEqual([rec.id, rec.state], [a.customer, 'changed'])
    assert.equal(r.headers.get('etag'), `"${rec.version}"`)
    assert.equal((await state()).phone, newOne)
    assert.equal((await state()).version, v0 + 1)
    assert.equal(await used([ok.old_challenge, ok.new_challenge]), 2)
    assert.equal(await live(), 0, 'every earlier session ended')
    assert.equal((await call(a, ok, randomUUID())).status, 401)
    assert.equal((await call(second, ok, randomUUID())).status, 401)
    const au = (
      await q.query(`select after_data from audit_event where action='phone_change' AND target=$1`, [
        a.customer,
      ])
    ).rows
    assert.equal(au.length, 1)
    assert.ok(!JSON.stringify(au[0].after_data).includes(newOne.slice(-6)))
    // After signing in again, a replay returns the first receipt and a changed request conflicts.
    const again = await session(a.p)
    assert.deepEqual(await (await call(again, ok, key)).json(), rec)
    await refuse(await call(again, { ...ok, new_phone: phone() }, key), 409, 'IDEMPOTENCY_CONFLICT')
    // The spent codes cannot move the account again, and the old number is free.
    await refuse(await call(again, ok, randomUUID()), 401, 'INVALID_CODE')
    assert.equal(
      (await q.query('select count(*)::int n from principal where phone=$1', [a.phone])).rows[0].n,
      0,
    )
    void extra
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const cust = (
      await q.query('select id from customer where actor=any($1)', [made]).catch(() => ({ rows: [] }))
    ).rows.map((r) => r.id)
    await run('delete from audit_event where actor=any($1) OR target=any($2)', [made, cust])
    await run('delete from challenge where id=any($1)', [chs])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
