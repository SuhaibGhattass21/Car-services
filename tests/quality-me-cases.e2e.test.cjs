require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('me cases: a customer lists only their own support cases', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'mc' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    cases = []
  let app
  const account = async (kind) => {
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
    else
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [id, p, 'E' + p.slice(0, 8), dept],
      )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, id }
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      dept,
      tag,
    ])
    const staff = await account('staff'),
      owner = await account('customer'),
      other = await account('customer'),
      empty = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/me/cases'
    const get = (qs, u) => fetch(url + qs, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const g = (r) => r.json()
    const make = async (who, kind, state, ago) => {
      const id = randomUUID()
      cases.push(id)
      await q.query(
        `insert into support_case(id,ref,customer,kind,summary,priority,opened,owner,resolution,state,updated_at)
 values($1,$2,$3,$4,'Private summary',true,now()-($5::int*interval '1 hour'),$6,'Internal note',$7,now()-($5::int*interval '1 hour'))`,
        [id, 'C' + id.slice(0, 12), who && who.id, kind, ago, staff.id, state],
      )
      return id
    }
    const c1 = await make(owner, 'complaint', 'open', 5),
      c2 = await make(owner, 'warranty', 'review', 4),
      c3 = await make(owner, 'callback', 'closed', 3),
      cOther = await make(other, 'dispute', 'open', 2),
      cNone = await make(null, 'other', 'open', 1)

    assert.equal((await get('', null)).status, 401)
    assert.equal((await get('', staff)).status, 403)
    for (const qs of ['?limit=0', '?limit=101', '?x=1', '?cursor=zz', '?updated_after=x'])
      assert.equal((await get(qs, owner)).status, 400, qs)
    const r = await get('', owner)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('cache-control'), 'no-store')
    const all = await g(r)
    assert.deepEqual(
      all.items.map((x) => x.id),
      [c1, c2, c3],
    )
    assert.equal(all.next_cursor, undefined)
    const one = all.items[1]
    assert.deepEqual(Object.keys(one).sort(), [
      'created_at',
      'id',
      'kind',
      'opened',
      'ref',
      'state',
      'updated_at',
      'version',
    ])
    assert.deepEqual([one.kind, one.state, one.version], ['warranty', 'review', 1])
    assert.equal(one.ref.length, 13)
    assert.ok(Date.parse(one.opened) < Date.now())
    // Internal notes, owner and priority never leave.
    const text = JSON.stringify(all)
    for (const hidden of [
      'Private summary',
      'Internal note',
      staff.id,
      'priority',
      'resolution',
      'summary',
    ])
      assert.ok(!text.includes(hidden), hidden)
    // Others see only theirs, and a customer with none sees nothing.
    assert.deepEqual(
      (await g(await get('', other))).items.map((x) => x.id),
      [cOther],
    )
    assert.deepEqual((await g(await get('', empty))).items, [])
    assert.ok(!(await g(await get('', other))).items.some((x) => [c1, c2, c3, cNone].includes(x.id)))
    // Paging and updated_after
    const p1 = await g(await get('?limit=2', owner))
    assert.deepEqual(
      p1.items.map((x) => x.id),
      [c1, c2],
    )
    assert.ok(p1.next_cursor)
    const p2 = await g(await get(`?limit=2&cursor=${p1.next_cursor}`, owner))
    assert.deepEqual([p2.items.map((x) => x.id), p2.next_cursor], [[c3], undefined])
    assert.equal((await get(`?cursor=${p1.next_cursor}`, other)).status, 200)
    const since = new Date(Date.now() - 4.5 * 3600000).toISOString()
    assert.deepEqual(
      (await g(await get('?updated_after=' + encodeURIComponent(since), owner))).items.map((x) => x.id),
      [c2, c3],
    )
    // A customer whose account is not active sees nothing.
    await q.query(`update principal set state='suspended' where id=$1`, [owner.p])
    assert.equal(
      (await get('', owner)).status === 200 ? (await g(await get('', owner))).items.length : 0,
      0,
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from support_case where id=any($1)', [cases])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
