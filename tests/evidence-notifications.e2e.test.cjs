require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('notifications: a customer marks their own message read', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'nr' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    keys = []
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
    const a = await account('customer'),
      b = await account('customer'),
      staff = await account('staff')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const ids = {}
    const note = async (name, customer, channel, state) => {
      const id = randomUUID()
      ids[name] = id
      await q.query(
        `insert into notification(id,customer,channel,dedupe,template_code,state,sent)
 values($1,$2,$3,$4,'milestone_dispatched',$5,case when $5 in ('sent','read') then now() end)`,
        [id, customer, channel, 'n:' + tag + ':' + name, state],
      )
    }
    await note('mine', a.id, 'in_app', 'sent')
    await note('mine2', a.id, 'in_app', 'sent')
    await note('pending', a.id, 'in_app', 'pending')
    await note('failed', a.id, 'in_app', 'failed')
    await note('push', a.id, 'push', 'sent')
    await note('theirs', b.id, 'in_app', 'sent')
    const read = (id, u = a, key = randomUUID()) => {
      if (key) keys.push(key)
      return fetch(`${root}/notifications/${id}/read`, {
        method: 'POST',
        headers: {
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(key ? { 'idempotency-key': key } : {}),
        },
      })
    }
    const row = async (id) => (await q.query('select * from notification where id=$1', [id])).rows[0]
    const audits = async (id) =>
      (await q.query(`select count(*)::int n from audit_event where target=$1`, [id])).rows[0].n

    // Access and input
    assert.equal((await read(ids.mine, null)).status, 401)
    assert.equal((await read(ids.mine, staff)).status, 403)
    assert.equal((await read('nope')).status, 400)
    assert.equal((await read(ids.mine, a, '')).status, 400)
    // Only your own delivered in-app messages can be read
    for (const name of ['theirs', 'pending', 'failed', 'push'])
      assert.equal((await read(ids[name])).status, 404, name)
    assert.equal((await read(randomUUID())).status, 404)
    assert.equal((await read(ids.mine, b)).status, 404)
    assert.equal((await row(ids.theirs)).state, 'sent')
    assert.equal((await row(ids.pending)).state, 'pending')
    assert.equal((await row(ids.mine)).state, 'sent')

    // Reading marks it once, keeping the time it was read
    const before = await row(ids.mine)
    const k = randomUUID()
    const r1 = await read(ids.mine, a, k)
    assert.equal(r1.status, 200)
    const b1 = await r1.json()
    assert.equal(b1.state, 'read')
    assert.equal(b1.version, before.version + 1)
    const after = await row(ids.mine)
    assert.deepEqual([after.state, after.version], ['read', before.version + 1])
    assert.ok(after.read_at)
    assert.equal(await audits(ids.mine), 1)
    assert.equal((await (await read(ids.mine, a, k)).json()).version, b1.version) // a retry replays
    // Reading it again changes nothing
    const again = await read(ids.mine)
    assert.equal(again.status, 200)
    assert.equal((await again.json()).version, b1.version)
    const still = await row(ids.mine)
    assert.equal(still.read_at.getTime(), after.read_at.getTime())
    assert.equal(await audits(ids.mine), 1)
    // The same key cannot be reused for another message
    assert.equal((await read(ids.mine2, a, k)).status, 409)
    assert.equal((await row(ids.mine2)).state, 'sent')
    // The list shows when it was read
    const list = await (
      await fetch(`${root}/me/notifications`, { headers: { authorization: 'Bearer ' + a.token } })
    ).json()
    const item = list.items.find((x) => x.id === ids.mine)
    assert.equal(item.state, 'read')
    assert.ok(item.read_at)
    assert.equal(list.items.find((x) => x.id === ids.mine2).read_at, undefined)
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run(
      `delete from audit_event where target in (select id from notification where dedupe like $1)`,
      ['n:' + tag + ':%'],
    )
    await run('delete from notification where dedupe like $1', ['n:' + tag + ':%'])
    await run('delete from dedup where key=any($1)', [keys])
    if (app) await app.close().catch(() => {})
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
