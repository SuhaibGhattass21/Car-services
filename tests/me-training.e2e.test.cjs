require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('me/training: an employee reads only their own records', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'mt' + randomUUID().slice(0, 8),
    base = randomUUID(),
    ownRole = randomUUID(),
    orgRole = randomUUID(),
    made = [],
    staffIds = []
  let app
  const account = async (name, kind = 'staff') => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : `${name}-${tag}`,
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
    ])
    if (kind !== 'customer') {
      staffIds.push(staff)
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, base],
      )
    }
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, staff }
  }
  const give = (u, role) =>
    q.query(`insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`, [
      randomUUID(),
      u.staff,
      role,
    ])
  const record = async (who, skill, category, state, o = {}) => {
    const id = randomUUID()
    await q.query(
      `insert into training(id,staff,category,skill,trainer,completed,expires,proof,state,updated_at)
 values($1,$2,$3,$4,'Secret Trainer',$5,$6,$7,$8,now()-($9||' minutes')::interval)`,
      [
        id,
        who.staff,
        category,
        skill,
        o.completed ?? null,
        o.expires ?? null,
        o.proof ?? null,
        state,
        String(o.age ?? 0),
      ],
    )
    return id
  }
  const day = 86400000
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      base,
      tag + 'base',
    ])
    for (const id of [ownRole, orgRole])
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        id,
        `r${randomUUID().slice(0, 6)}-${tag}`,
      ])
    for (const [role, scope] of [
      [ownRole, 'own'],
      [orgRole, 'organization'],
    ])
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,'get_me_training',$3,true)`,
        [randomUUID(), role, scope],
      )
    const me = await account('me'),
      mate = await account('mate'),
      hr = await account('hr'),
      nobody = await account('nobody'),
      cust = await account('c', 'customer')
    await give(me, ownRole)
    await give(mate, ownRole)
    await give(hr, orgRole)
    const a = await record(me, 'welding', 'onboarding', 'assigned', { age: 40 }),
      b = await record(me, 'brakes', 'training', 'completed', {
        completed: new Date(Date.now() - day),
        age: 30,
      }),
      c = await record(me, 'hv safety', 'certificate', 'verified', {
        completed: new Date(Date.now() - 5 * day),
        expires: new Date(Date.now() + 30 * day),
        age: 20,
      }),
      stale = await record(me, 'first aid', 'qualification', 'verified', {
        completed: new Date(Date.now() - 400 * day),
        expires: new Date(Date.now() - day),
        age: 10,
      }),
      gone = await record(me, 'forklift', 'certificate', 'expired', {
        expires: new Date(Date.now() - 2 * day),
        age: 5,
      }),
      theirs = await record(mate, 'welding', 'training', 'assigned')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/me/training'
    const call = (s, u) => fetch(url + s, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })

    assert.equal((await call('', null)).status, 401)
    for (const u of [nobody, cust, hr]) assert.equal((await call('', u)).status, 403)
    for (const s of [
      '?limit=0',
      '?limit=101',
      '?x=1',
      '?updated_after=today',
      '?cursor=zz',
      '?staff=' + me.staff,
    ])
      assert.equal((await call(s, me)).status, 400, s)

    const r = await call('', me)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('cache-control'), 'no-store')
    const page = await r.json()
    assert.deepEqual(
      page.items.map((i) => i.id),
      [a, b, c, stale, gone],
    )
    assert.ok(!page.items.some((i) => i.id === theirs))
    assert.deepEqual(
      page.items.map((i) => i.state),
      ['assigned', 'completed', 'verified', 'expired', 'expired'],
    )
    assert.equal(page.items.find((i) => i.id === stale).state, 'expired', 'past expiry reads as expired')
    assert.equal(
      (await q.query('select state from training where id=$1', [stale])).rows[0].state,
      'verified',
      'stored state is untouched',
    )
    assert.deepEqual(
      Object.keys(page.items[0]).sort(),
      ['category', 'id', 'skill', 'state'],
      'no empty fields',
    )
    assert.deepEqual(Object.keys(page.items[2]).sort(), [
      'category',
      'completed',
      'expires',
      'id',
      'skill',
      'state',
    ])
    for (const i of page.items)
      for (const k of ['trainer', 'proof', 'verifier', 'version']) assert.ok(!(k in i), k)
    assert.deepEqual(
      (await (await call('', mate)).json()).items.map((i) => i.id),
      [theirs],
    )

    const seen = []
    let cursor
    do {
      const p = await (await call('?limit=2' + (cursor ? '&cursor=' + cursor : ''), me)).json()
      seen.push(...p.items.map((i) => i.id))
      cursor = p.next_cursor
    } while (cursor)
    assert.deepEqual(seen, [a, b, c, stale, gone])
    const t = (
      await q.query(
        `select to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') t from training where id=$1`,
        [c],
      )
    ).rows[0].t
    assert.deepEqual(
      (await (await call('?updated_after=' + t, me)).json()).items.map((i) => i.id),
      [stale, gone],
    )
    const c1 = (await (await call('?limit=1', me)).json()).next_cursor
    assert.equal(
      (await call('?limit=1&updated_after=2020-01-01T00:00:00Z&cursor=' + c1, me)).status,
      400,
    )
    assert.equal(
      (
        await fetch((await app.getUrl()) + '/api/v1/me/attendance?limit=1&cursor=' + c1, {
          headers: { authorization: 'Bearer ' + me.token },
        })
      ).status,
      400,
      'a cursor from this listing is not valid for another',
    )

    await q.query(`update grant_rule set active=false where role=$1 AND operation='get_me_training'`, [
      ownRole,
    ])
    assert.equal((await call('', me)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from training where staff=any($1)', [staffIds])
    await run('delete from staff_role where role=any($1)', [[ownRole, orgRole]])
    await run('delete from grant_rule where role=any($1)', [[ownRole, orgRole]])
    await run('delete from role where id=any($1)', [[ownRole, orgRole]])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [base])
    await q.end().catch(() => {})
  }
})
