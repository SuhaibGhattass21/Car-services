require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('get_auth_sessions lists only the caller active sessions', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const a = randomUUID(),
    b = randomUUID()
  let app
  const phone = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
  const add = async (actor, device, { age, revoked = false, expired = false, mfa = false } = {}) => {
    const id = randomUUID(),
      token = randomBytes(32).toString('base64url')
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at,revoked_at,mfa_at,created_at,updated_at)
 values($1,$2,$3,$4,${expired ? "now()-interval '1 minute'" : "now()+interval '1 hour'"},${revoked ? 'now()' : 'NULL'},${mfa ? 'now()' : 'NULL'},
 now()-($5||' minutes')::interval,now()-($5||' minutes')::interval)`,
      [id, actor, device, tokenHash(token), String(age ?? 0)],
    )
    return { id, token }
  }
  try {
    await q.connect()
    for (const p of [a, b])
      await q.query(`insert into principal(id,kind,phone,state) values($1,'customer',$2,'active')`, [
        p,
        phone(),
      ])
    const s = [
      await add(a, 'phone-1', { age: 50, mfa: true }),
      await add(a, 'phone-2', { age: 40 }),
      await add(a, 'laptop', { age: 30 }),
      await add(a, 'tablet', { age: 20 }),
      await add(a, 'caller', { age: 10 }),
    ]
    await add(a, 'revoked', { age: 5, revoked: true })
    await add(a, 'expired', { age: 5, expired: true })
    const foreign = await add(b, 'someone-else', { age: 1 })
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/auth/sessions'
    const get = (qs, token = s[4].token) =>
      fetch(url + qs, { headers: token ? { authorization: 'Bearer ' + token } : {} })

    assert.equal((await get('', null)).status, 401)
    for (const bad of [
      '?limit=0',
      '?limit=101',
      '?limit=x',
      '?updated_after=yesterday',
      '?extra=1',
      '?cursor=zz',
      '?limit=2&limit=3',
    ])
      assert.equal((await get(bad)).status, 400, bad)

    let r = await get('')
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('cache-control'), 'no-store')
    const all = await r.json()
    assert.equal(all.next_cursor, undefined)
    assert.deepEqual(
      all.items.map((i) => i.id),
      s.map((x) => x.id),
      'oldest update first, own active only',
    )
    for (const i of all.items) {
      assert.ok(
        ['id', 'device', 'created_at', 'expires_at', 'mfa_at'].every((k) => k in i || k === 'mfa_at'),
      )
      assert.ok(
        Object.keys(i).every((k) => ['id', 'device', 'created_at', 'expires_at', 'mfa_at'].includes(k)),
      )
    }
    assert.ok(all.items[0].mfa_at && !('mfa_at' in all.items[1]))
    assert.equal(JSON.stringify(all).includes(s[0].token), false)
    assert.equal(JSON.stringify(all).includes(tokenHash(s[0].token)), false)
    assert.equal(
      all.items.some((i) => i.id === foreign.id),
      false,
    )

    // Paging walks every row once, and the cursor is bound to caller and filters.
    const seen = []
    let cursor,
      pages = 0
    do {
      r = await get('?limit=2' + (cursor ? '&cursor=' + cursor : ''))
      const page = await r.json()
      seen.push(...page.items.map((i) => i.id))
      cursor = page.next_cursor
      pages++
    } while (cursor)
    assert.deepEqual(
      seen,
      s.map((x) => x.id),
    )
    assert.equal(pages, 3)
    const first = (await (await get('?limit=2')).json()).next_cursor
    assert.equal((await get('?limit=2&cursor=' + first, foreign.token)).status, 400, 'another caller')
    assert.equal(
      (await get('?limit=2&updated_after=2020-01-01T00:00:00Z&cursor=' + first)).status,
      400,
      'other filters',
    )

    // Deltas only return sessions updated after the instant.
    // Take the instant from the database: JavaScript dates would truncate microseconds.
    const row = (
      await q.query(
        `select to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') t from session_record where id=$1`,
        [s[2].id],
      )
    ).rows[0]
    r = await get('?updated_after=' + encodeURIComponent(row.t))
    assert.deepEqual(
      (await r.json()).items.map((i) => i.id),
      [s[3].id, s[4].id],
    )

    // A revoked session disappears and the other account's list is separate.
    await q.query('update session_record set revoked_at=now() where id=$1', [s[1].id])
    assert.equal((await (await get('')).json()).items.length, 4)
    const mine = await (await get('', foreign.token)).json()
    assert.deepEqual(
      mine.items.map((i) => i.id),
      [foreign.id],
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from session_record where actor=any($1)', [[a, b]])
    await run('delete from principal where id=any($1)', [[a, b]])
    await q.end().catch(() => {})
  }
})
