require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, createHash } = require('node:crypto')
const { Client } = require('pg'),
  Redis = require('ioredis')
const { createApp } = require('../dist/main')
const { dbConfig, redisOptions } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')
const fp = (login) => 'recover:' + createHash('sha256').update(login).digest('hex').slice(0, 32)

test(
  'post_auth_recover is generic and sends one secret to the phone on file',
  { timeout: 60000 },
  async () => {
    const q = new Client(dbConfig('migrator')),
      redis = new Redis(redisOptions())
    const tag = randomUUID().slice(0, 8),
      dept = randomUUID(),
      made = [],
      logins = [],
      keys = [],
      sent = []
    let app,
      down = false
    const user = async (name, { active = true, state = 'active', password = true } = {}) => {
      const p = randomUUID(),
        s = randomUUID(),
        login = `${name}-${tag}`,
        phone = '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
      made.push([p, s])
      logins.push(login)
      await q.query(
        `insert into principal(id,kind,login,password_hash,state) values($1,'staff',$2,$3,$4)`,
        [p, login, password ? 'scrypt$x' : null, state],
      )
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T',$4,$5,'t','employee','2020-01-01',$6)`,
        [s, p, 'E' + login, phone, dept, active],
      )
      return { p, login, phone }
    }
    const invitations = async (actor) =>
      (
        await q.query(
          `select * from invitation where actor=$1 AND purpose='recovery' order by created_at`,
          [actor],
        )
      ).rows
    try {
      await q.connect()
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'d','D',true)`,
        [dept, 'd' + tag],
      )
      app = await createApp({
        codeSender: {
          async send(phone, secret) {
            if (down) throw new Error('down')
            sent.push({ phone, secret })
          },
        },
      })
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/auth/recover'
      const post = (body, k = randomUUID()) => {
        if (k) keys.push(k)
        return fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(k ? { 'idempotency-key': k } : {}) },
          body: JSON.stringify(body),
        })
      }
      const known = await user('known'),
        gone = await user('gone', { active: false }),
        pending = await user('pending', { state: 'pending' }),
        nopw = await user('nopw', { password: false })

      for (const bad of [{}, { login: '' }, { login: 'a', extra: 1 }, { login: 5 }, { login: '   ' }])
        assert.equal((await post(bad)).status, 400)
      assert.equal((await post({ login: known.login }, null)).status, 400)
      assert.equal(sent.length, 0)

      // A known account gets one secret on its own phone. Only the digest is stored.
      let r = await post({ login: known.login.toUpperCase() })
      assert.equal(r.status, 200)
      assert.equal(r.headers.get('cache-control'), 'no-store')
      const knownReceipt = await r.json()
      assert.deepEqual(Object.keys(knownReceipt).sort(), ['correlation', 'id', 'state', 'version'])
      assert.equal(sent.length, 1)
      assert.equal(sent[0].phone, known.phone)
      const first = (await invitations(known.p))[0]
      assert.equal(first.id, knownReceipt.id)
      assert.equal(first.token_hash, tokenHash(sent[0].secret))
      assert.ok(first.used_at === null)
      const mins = (new Date(first.expires_at) - Date.now()) / 60000
      assert.ok(mins > 14 && mins <= 15)

      // Unknown and ineligible logins look exactly the same and send nothing.
      const strip = ({ id, correlation, ...x }) => x
      for (const login of ['nobody-' + tag, gone.login, pending.login, nopw.login]) {
        logins.push(login)
        r = await post({ login })
        assert.equal(r.status, 200, login)
        assert.deepEqual(strip(await r.json()), strip(knownReceipt))
      }
      assert.equal(sent.length, 1)
      for (const u of [gone, pending, nopw]) assert.equal((await invitations(u.p)).length, 0)

      // A newer request replaces the open one.
      r = await post({ login: known.login })
      assert.equal(r.status, 200)
      const both = await invitations(known.p)
      assert.equal(both.length, 2)
      assert.ok(new Date(both[0].expires_at) <= new Date(), 'old secret is dead')
      assert.ok(new Date(both[1].expires_at) > new Date())
      assert.equal(sent.length, 2)

      // The same key and content replays the saved receipt. A different login conflicts.
      const k = randomUUID()
      const a = await (await post({ login: known.login }, k)).json()
      const again = await post({ login: known.login }, k)
      assert.equal(again.status, 200)
      assert.deepEqual(await again.json(), a)
      assert.equal(sent.length, 3, 'a replay sends nothing')
      assert.equal((await post({ login: gone.login }, k)).status, 409)

      // Delivery failure is invisible to the caller and recorded for operators.
      down = true
      r = await post({ login: known.login })
      assert.equal(r.status, 200)
      assert.deepEqual(strip(await r.json()), strip(knownReceipt))
      down = false
      assert.equal(
        (
          await q.query(
            `select 1 from audit_event where actor=$1 AND action='staff_recover_delivery_failed'`,
            [known.p],
          )
        ).rowCount,
        1,
      )
      // No secret reaches replay history or the audit trail.
      const store = JSON.stringify([
        (await q.query(`select result from dedup where key=any($1)`, [keys])).rows,
        (await q.query(`select after_data from audit_event where actor=$1`, [known.p])).rows,
      ])
      for (const s of sent) assert.equal(store.includes(s.secret), false)

      // Requests are throttled per login, known or not.
      const flood = 'flood-' + tag
      logins.push(flood)
      for (let i = 0; i < 5; i++) assert.equal((await post({ login: flood })).status, 200)
      assert.equal((await post({ login: flood })).status, 429)
    } finally {
      if (app) await app.close()
      for (const l of logins) await redis.del(fp(l)).catch(() => {})
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      for (const [p, s] of made) {
        await run('delete from invitation where actor=$1', [p])
        await run('delete from audit_event where actor=$1', [p])
        await run('delete from staff where id=$1', [s])
        await run('delete from principal where id=$1', [p])
      }
      await run('delete from dedup where key=any($1)', [keys])
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
      redis.disconnect()
    }
  },
)
