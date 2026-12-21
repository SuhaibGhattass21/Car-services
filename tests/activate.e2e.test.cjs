require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, createHash, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const c = require('../dist/modules/identity/domain/rules/credentials.rules')
const sha = (t) => createHash('sha256').update(t).digest('hex')

test('staff activation: single use, enrollment only, no session', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator')),
    made = []
  let app
  const tag = randomUUID().slice(0, 8),
    dept = randomUUID()
  const invite = async (name, { state = 'pending', expires = "now() + interval '1 hour'" } = {}) => {
    const p = randomUUID(),
      s = randomUUID(),
      token = randomBytes(32).toString('base64url')
    made.push([p, s])
    await q.query(`insert into principal(id,kind,login,state) values($1,'staff',$2,$3)`, [
      p,
      `${name}-${tag}`,
      state,
    ])
    await q.query(
      `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
      [s, p, 'E' + name + tag, dept],
    )
    await q.query(
      `insert into invitation(id,actor,purpose,token_hash,expires_at) values($1,$2,'activation',$3,${expires})`,
      [randomUUID(), p, sha(token)],
    )
    return { p, token, login: `${name}-${tag}` }
  }
  try {
    await q.connect()
    await q.query(
      `insert into department(id,code,name_ar,name_en,active) values($1,$2,'d','Dept',true)`,
      [dept, 'a' + tag],
    )
    const sent = []
    let broken = false
    app = await createApp({
      codeSender: {
        async send(phone, code) {
          if (broken) throw new Error('down')
          sent.push({ phone, code })
        },
      },
    })
    await app.listen(0, '127.0.0.1')
    const base = (await app.getUrl()) + '/api/v1/auth/'
    const post = (path, body, key = randomUUID()) =>
      fetch(base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': key },
        body: JSON.stringify(body),
      })
    const good = await invite('good'),
      old = await invite('old', { expires: "now() - interval '1 minute'" }),
      live = await invite('live', { state: 'active' })
    const pw = 'a-long-enough-password'

    assert.equal((await post('activate', { invitation: good.token, password: 'short' })).status, 400)
    assert.equal((await post('activate', { invitation: good.token, password: pw, x: 1 })).status, 400)
    assert.equal(
      (
        await fetch(base + 'activate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
      ).status,
      400,
    )
    assert.equal((await post('activate', { invitation: 'nonsense', password: pw })).status, 401)
    assert.equal((await post('activate', { invitation: old.token, password: pw })).status, 401)
    assert.equal((await post('activate', { invitation: live.token, password: pw })).status, 401)

    const down = await invite('down')
    broken = true
    assert.equal(
      (await post('activate', { invitation: down.token, password: pw })).status,
      503,
      'delivery failure rolls back',
    )
    broken = false
    assert.equal(
      (await q.query('select used_at from invitation where actor=$1', [down.p])).rows[0].used_at,
      null,
    )
    assert.equal(
      (await post('activate', { invitation: down.token, password: pw })).status,
      200,
      'invitation still usable',
    )
    assert.equal(sent.length, 1)

    sent.length = 0
    const key = randomUUID(),
      ok = await post('activate', { invitation: good.token, password: pw }, key)
    assert.equal(ok.status, 200)
    const body = await ok.json()
    assert.deepEqual(Object.keys(body), ['enrollment'])
    assert.equal(ok.headers.get('set-cookie'), null)

    const row = (await q.query('select password_hash,state from principal where id=$1', [good.p]))
      .rows[0]
    assert(await c.checkPassword(pw, row.password_hash))
    assert.equal(row.state, 'pending', 'activation completes only after the factor step')
    assert.equal((await q.query('select 1 from session_record where actor=$1', [good.p])).rows.length, 0)
    const invs = (
      await q.query(
        'select token_hash,used_at,expires_at from invitation where actor=$1 order by created_at',
        [good.p],
      )
    ).rows
    assert.equal(invs.length, 2)
    assert(invs.find((r) => r.token_hash === sha(good.token)).used_at)
    const enr = invs.find((r) => r.token_hash === sha(body.enrollment))
    assert(enr && !enr.used_at && new Date(enr.expires_at) > new Date())
    const dedup = await q.query(`select result::text r from dedup where scope like 'post_auth_activ%'`)
    assert(!JSON.stringify(dedup.rows).includes(body.enrollment))

    assert.equal(
      (await post('activate', { invitation: good.token, password: pw })).status,
      401,
      'single use',
    )
    assert.equal(
      (await post('activate', { invitation: good.token, password: pw }, key)).status,
      409,
      'key replay',
    )
    assert.equal(
      (await post('staff', { login: good.login, password: pw })).status,
      401,
      'pending account cannot sign in',
    )
  } finally {
    if (app) await app.close()
    for (const [p, s] of made) {
      for (const sql of [
        'delete from challenge where actor=$1',
        'delete from audit_event where actor=$1',
        'delete from invitation where actor=$1',
      ])
        await q.query(sql, [p]).catch(() => {})
      await q.query('delete from staff where id=$1', [s]).catch(() => {})
      await q.query('delete from principal where id=$1', [p]).catch(() => {})
    }
    await q.query("delete from dedup where scope like 'post_auth_activ%'").catch(() => {})
    await q.query('delete from department where id=$1', [dept]).catch(() => {})
    await q.end().catch(() => {})
  }
})
