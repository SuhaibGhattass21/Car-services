require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('exports: ask for a report file and follow its status', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'ex' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    roles = [],
    keys = [],
    jobs = []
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
    let role = null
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
        role = randomUUID()
        roles.push(role)
        await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
          role,
          'r' + role.slice(0, 12) + tag,
        ])
        for (const [op, scope] of grants)
          await q.query(
            `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
            [randomUUID(), role, op, scope],
          )
        await q.query(
          `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
          [randomUUID(), id, role],
        )
      }
    }
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, id, role }
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      dept,
      tag,
    ])
    const full = [
      ['post_exports', 'organization'],
      ['get_exports_id_status', 'organization'],
      ['get_invoices', 'organization'],
    ]
    const fin = await account('staff', full),
      other = await account('staff', full),
      noRead = await account('staff', full.slice(0, 2)),
      nobody = await account('staff'),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const post = (body, u = fin, key = randomUUID()) => {
      keys.push(key)
      return fetch(root + '/exports', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(key ? { 'idempotency-key': key } : {}),
        },
        body: JSON.stringify(body),
      })
    }
    const status = (id, u = fin) =>
      fetch(root + '/exports/' + id + '/status', {
        headers: u ? { authorization: 'Bearer ' + u.token } : {},
      })
    const ok = { report: 'invoices', format: 'xlsx' }

    // Access: the export right and the right to read the report are both needed
    assert.equal((await post(ok, null)).status, 401)
    assert.equal((await post(ok, cust)).status, 403)
    assert.equal((await post(ok, nobody)).status, 403)
    assert.equal((await post(ok, noRead)).status, 403)
    // Input: only named reports, formats and filters
    for (const bad of [
      {},
      { report: 'invoices' },
      { format: 'pdf' },
      { report: 'secrets', format: 'pdf' },
      { report: 'toString', format: 'pdf' },
      { ...ok, format: 'csv' },
      { ...ok, extra: 1 },
      { ...ok, filters: { cost: 1 } },
      { ...ok, filters: { starts: '2026-02-30' } },
      { ...ok, filters: { starts: '2026-03-01', ends: '2026-02-01' } },
      { ...ok, filters: { department: 'nope' } },
      { ...ok, filters: [] },
      [],
    ])
      assert.equal((await post(bad)).status, 400, JSON.stringify(bad))
    assert.equal((await post(ok, fin, '')).status, 400)

    // A request is queued for the requester, with its filters kept
    const key = randomUUID()
    const body = {
      ...ok,
      filters: { starts: '2026-01-01', ends: '2026-01-31', department: dept, status: 'issued' },
    }
    const r1 = await post(body, fin, key)
    assert.equal(r1.status, 201)
    const b1 = await r1.json()
    assert.equal(b1.state, 'queued')
    assert.equal(b1.version, 1)
    const row = (await q.query('select * from export_job where id=$1', [b1.id])).rows[0]
    assert.equal(row.staff, fin.id)
    assert.equal(row.report, 'invoices')
    assert.equal(row.format, 'xlsx')
    assert.equal(row.state, 'queued')
    assert.equal(row.asset, null)
    assert.deepEqual(row.filters, body.filters)
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from audit_event where target=$1 and action='export_request'`,
          [b1.id],
        )
      ).rows[0].n,
      1,
    )
    // Same key, same request: the same export. Same key, other content: refused.
    assert.equal((await (await post(body, fin, key)).json()).id, b1.id)
    assert.equal(
      (await q.query('select count(*)::int n from export_job where staff=$1', [fin.id])).rows[0].n,
      1,
    )
    assert.equal((await post({ ...body, format: 'pdf' }, fin, key)).status, 409)

    // Status: requester only
    const s1 = await status(b1.id)
    assert.equal(s1.status, 200)
    assert.deepEqual(await s1.json(), { id: b1.id, state: 'queued' })
    assert.equal((await status(b1.id, other)).status, 404)
    assert.equal((await status(b1.id, nobody)).status, 403)
    assert.equal((await status(b1.id, cust)).status, 403)
    assert.equal((await status(b1.id, null)).status, 401)
    assert.equal((await status('nope')).status, 400)
    assert.equal((await status(randomUUID())).status, 404)
    // Ready until its download window closes, then expired
    await q.query(`update export_job set state='ready',expires=now()+interval '1 hour' where id=$1`, [
      b1.id,
    ])
    const s2 = await (await status(b1.id)).json()
    assert.equal(s2.state, 'ready')
    assert.ok(Date.parse(s2.expires) > Date.now())
    await q.query(`update export_job set expires=now()-interval '1 minute' where id=$1`, [b1.id])
    assert.equal((await (await status(b1.id)).json()).state, 'expired')
    // A revoked read right ends access to the status of that export
    await q.query(`update grant_rule set active=false where role=$1 and operation='get_invoices'`, [
      fin.role,
    ])
    assert.equal((await status(b1.id)).status, 403)
    assert.equal((await post(ok)).status, 403)
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from export_job where staff in (select id from staff where actor=any($1))', [made])
    await run('delete from dedup where key=any($1)', [keys])
    if (app) await app.close().catch(() => {})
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
