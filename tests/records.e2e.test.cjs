require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('records: allow-listed directory edits and guarded archiving', { timeout: 90000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'rc' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    other = randomUUID(),
    made = [],
    keys = [],
    roles = [],
    depts = [base, other],
    lookups = []
  let app
  const role = async (name) => {
    const id = randomUUID()
    roles.push(id)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'Label',true)`, [
      id,
      `${name}-${tag}`,
    ])
    return id
  }
  const grant = (r, op, scope) =>
    q.query(`insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`, [
      randomUUID(),
      r,
      op,
      scope,
    ])
  const account = async (name, o = {}) => {
    const { kind = 'staff', dept = base } = o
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
    if (kind !== 'customer')
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'Tech','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, dept],
      )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, staff }
  }
  const give = (u, r) =>
    q.query(`insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`, [
      randomUUID(),
      u.staff,
      r,
    ])
  const ver = async (table, id) =>
    (await q.query(`select version from ${table} where id=$1`, [id])).rows[0].version
  try {
    await q.connect()
    for (const [id, c] of [
      [base, 'a'],
      [other, 'b'],
    ])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'ع','Old',true)`,
        [id, tag + c],
      )
    const R = { sa: await role('sa'), mgr: await role('mgr'), emp: await role('emp') }
    for (const op of ['post_records_id_archive', 'patch_records_id_metadata'])
      await grant(R.sa, op, 'organization')
    await grant(R.mgr, 'patch_records_id_metadata', 'department')
    await grant(R.mgr, 'post_records_id_archive', 'department')
    await grant(R.emp, 'patch_records_id_metadata', 'own')
    const sa = await account('sa'),
      mgr = await account('mgr'),
      emp = await account('emp'),
      peer = await account('peer'),
      away = await account('away', { dept: other }),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    await give(sa, R.sa)
    await give(mgr, R.mgr)
    await give(emp, R.emp)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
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
    const archive = (id, u, body, version, key = randomUUID()) =>
      call(`/records/${id}/archive`, 'POST', u, body, { key, match: version })
    const patch = (id, u, body, version, key = randomUUID()) =>
      call(`/records/${id}/metadata`, 'PATCH', u, body, { key, match: version })
    const refuse = async (r, status, code) => {
      const b = await r.json()
      assert.deepEqual([r.status, b.code], [status, code], JSON.stringify(b))
    }
    const meta = (target_type, changes) => ({ target_type, changes })
    const arch = (target_type, reason = 'obsolete') => ({ target_type, reason })

    // Access.
    assert.equal((await archive(base, null, arch('department'), 1)).status, 401)
    assert.equal((await patch(base, null, meta('department', { name_en: 'x' }), 1)).status, 401)
    for (const u of [nobody, cust]) {
      assert.equal((await archive(base, u, arch('department'), 1)).status, 403)
      assert.equal((await patch(base, u, meta('department', { name_en: 'x' }), 1)).status, 403)
    }
    assert.equal(
      (await archive(base, mgr, arch('department'), 1)).status,
      403,
      'archive is organization-wide only',
    )
    assert.equal(
      (await patch(base, mgr, meta('department', { name_en: 'x' }), 1)).status,
      403,
      'shared labels too',
    )
    assert.equal((await patch(R.emp, emp, meta('role', { label: 'x' }), 1)).status, 403)

    // Validation.
    for (const bad of [
      null,
      {},
      arch('staff'),
      arch('planet'),
      { target_type: 'department' },
      { ...arch('department'), extra: 1 },
      arch('department', ' '),
      arch('department', 'x'.repeat(1001)),
    ])
      assert.equal((await archive(base, sa, bad, 1)).status, 400, JSON.stringify(bad))
    for (const bad of [
      null,
      {},
      meta('planet', { label: 'x' }),
      meta('department', {}),
      meta('department', { active: false }),
      meta('department', { name_en: ' ' }),
      meta('department', { name_en: 5 }),
      meta('department', { name_en: null }),
      meta('staff', { phone: '+201000000001' }),
      meta('staff', { job_title: null }),
      meta('staff', { contact: 'x'.repeat(201) }),
      meta('role', { code: 'x' }),
      { ...meta('role', { label: 'x' }), extra: 1 },
    ])
      assert.equal((await patch(base, sa, bad, 1)).status, 400, JSON.stringify(bad))
    assert.equal(
      (await call(`/records/${base}/archive`, 'POST', sa, arch('department'), { match: 1 })).status,
      400,
      'key required',
    )
    assert.equal(
      (await call(`/records/${base}/archive`, 'POST', sa, arch('department'), { key: randomUUID() }))
        .status,
      400,
      'If-Match required',
    )
    assert.equal((await archive('nope', sa, arch('department'), 1)).status, 400)
    assert.equal((await archive(randomUUID(), sa, arch('department'), 1)).status, 404)
    assert.equal((await patch(randomUUID(), sa, meta('department', { name_en: 'x' }), 1)).status, 404)

    // Metadata.
    const k = randomUUID()
    const r1 = await patch(base, sa, meta('department', { name_en: 'Workshop', name_ar: 'ورشة' }), 1, k)
    assert.equal(r1.status, 200)
    const rc = await r1.json()
    assert.deepEqual([rc.id, rc.version, rc.state], [base, 2, 'updated'])
    assert.deepEqual(
      await (
        await patch(base, sa, meta('department', { name_en: 'Workshop', name_ar: 'ورشة' }), 1, k)
      ).json(),
      rc,
      'replay',
    )
    assert.equal(
      (await patch(base, sa, meta('department', { name_en: 'Other' }), 1, k)).status,
      409,
      'same key other content',
    )
    assert.deepEqual(
      (await q.query('select name_en,name_ar,version from department where id=$1', [base])).rows[0],
      { name_en: 'Workshop', name_ar: 'ورشة', version: 2 },
    )
    assert.equal((await patch(base, sa, meta('department', { name_en: 'Late' }), 1)).status, 412)
    await refuse(await patch(base, sa, meta('department', { name_en: 'Workshop' }), 2), 422, 'NO_CHANGE')
    assert.equal(await ver('department', base), 2, 'no change leaves the version')
    assert.equal((await patch(R.sa, sa, meta('role', { label: 'Chief' }), 1)).status, 200)
    assert.equal((await q.query('select label from role where id=$1', [R.sa])).rows[0].label, 'Chief')
    // Labels never touch grants or codes.
    assert.equal(
      (await q.query('select count(*)::int c from grant_rule where role=$1 AND active', [R.sa])).rows[0]
        .c,
      2,
    )
    const make = randomUUID()
    lookups.push(make)
    await q.query(
      `insert into lookup(id,family,code,label_en,label_ar,active) values($1,'make',$2,'M','م',true)`,
      [make, 'mk' + tag],
    )
    assert.equal((await patch(make, sa, meta('lookup', { label_en: 'Maker' }), 1)).status, 200)
    // Staff: own scope is only themselves, department scope only their department.
    assert.equal(
      (await patch(emp.staff, emp, meta('staff', { contact: 'emp@example.test', job_title: 'Lead' }), 1))
        .status,
      200,
    )
    assert.deepEqual(
      (await q.query('select contact,job_title from staff where id=$1', [emp.staff])).rows[0],
      { contact: 'emp@example.test', job_title: 'Lead' },
    )
    assert.equal(
      (await patch(peer.staff, emp, meta('staff', { contact: 'x' }), 1)).status,
      404,
      'not their own record',
    )
    assert.equal(
      (await patch(peer.staff, mgr, meta('staff', { contact: 'peer@example.test' }), 1)).status,
      200,
    )
    assert.equal(
      (await patch(away.staff, mgr, meta('staff', { contact: 'x' }), 1)).status,
      404,
      'another department',
    )
    assert.equal(
      (await patch(away.staff, sa, meta('staff', { contact: 'away@example.test' }), 1)).status,
      200,
    )
    assert.equal(
      (await patch(away.staff, sa, meta('staff', { contact: null }), 2)).status,
      200,
      'a contact may be cleared',
    )
    assert.equal(
      (await q.query('select contact from staff where id=$1', [away.staff])).rows[0].contact,
      null,
    )
    // The staff's phone, login and department are never reachable here.
    assert.equal(
      (await q.query('select phone,department from staff where id=$1', [away.staff])).rows[0].phone,
      '+201000000000',
    )
    const au = (
      await q.query(
        `select before_data,after_data,actor from audit_event where action='record_metadata' AND target=$1`,
        [base],
      )
    ).rows
    assert.equal(au.length, 1)
    assert.deepEqual(
      [au[0].before_data, au[0].after_data],
      [
        { name_en: 'Old', name_ar: 'ع' },
        { name_en: 'Workshop', name_ar: 'ورشة' },
      ],
    )

    // Archive, guarded by live references.
    await refuse(await archive(base, sa, arch('department'), 2), 409, 'RECORD_IN_USE')
    assert.equal(
      (await q.query('select active from department where id=$1', [base])).rows[0].active,
      true,
    )
    await refuse(await archive(R.mgr, sa, arch('role'), 1), 409, 'RECORD_IN_USE')
    const spare = await role('spare')
    const ar = await archive(spare, sa, arch('role', 'unused'), 1)
    assert.equal(ar.status, 200)
    const arec = await ar.json()
    assert.deepEqual([arec.id, arec.version, arec.state], [spare, 2, 'archived'])
    assert.equal((await q.query('select active from role where id=$1', [spare])).rows[0].active, false)
    await refuse(await archive(spare, sa, arch('role'), 2), 409, 'INVALID_STATE')
    assert.equal((await archive(spare, sa, arch('role'), 1)).status, 412, 'stale')
    assert.equal(
      (await archive(spare, sa, arch('department'), 2)).status,
      404,
      'type must match the record',
    )
    const aud = (
      await q.query(
        `select reason,after_data from audit_event where action='record_archive' AND target=$1`,
        [spare],
      )
    ).rows
    assert.deepEqual([aud.length, aud[0].reason, aud[0].after_data], [1, 'unused', { active: false }])
    // A role with an open task blocks even without assignments.
    const busy = await role('busy'),
      task = randomUUID()
    await q.query(
      `insert into task(id,department,role,kind,target_type,target,state) values($1,$2,$3,'k','t',$4,'queued')`,
      [task, base, busy, randomUUID()],
    )
    await refuse(await archive(busy, sa, arch('role'), 1), 409, 'RECORD_IN_USE')
    await q.query(`update task set state='cancelled' where id=$1`, [task])
    assert.equal((await archive(busy, sa, arch('role'), 1)).status, 200)
    await q.query('delete from task where id=$1', [task])
    // A department with nothing live archives. A lookup with an active child does not.
    const empty = randomUUID()
    depts.push(empty)
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'ع','E',true)`, [
      empty,
      tag + 'e',
    ])
    assert.equal((await archive(empty, sa, arch('department'), 1)).status, 200)
    const child = randomUUID()
    lookups.push(child)
    await q.query(
      `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,'model',$2,$3,'C','س',true)`,
      [child, 'md' + tag, make],
    )
    await refuse(await archive(make, sa, arch('lookup'), 2), 409, 'RECORD_IN_USE')
    assert.equal((await archive(child, sa, arch('lookup'), 1)).status, 200)
    assert.equal((await archive(make, sa, arch('lookup'), 2)).status, 200)
    assert.equal((await q.query('select active from lookup where id=$1', [make])).rows[0].active, false)
    // Grants are live.
    await q.query(
      `update grant_rule set active=false where operation='post_records_id_archive' AND role=$1`,
      [R.sa],
    )
    assert.equal((await archive(other, sa, arch('department'), 1)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const targets = [...depts, ...roles, ...lookups, ...made]
    await run('delete from audit_event where target=any($1) OR actor=any($2)', [targets, made])
    await run('delete from task where role=any($1)', [roles])
    await run('delete from lookup where id=any($1)', [lookups])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=any($1)', [depts])
    await q.end().catch(() => {})
  }
})
