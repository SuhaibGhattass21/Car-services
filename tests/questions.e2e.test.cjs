require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('questions: Super Admin builds typed fields on draft templates', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'qs' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    adminRole = randomUUID(),
    deptRole = randomUUID(),
    made = [],
    keys = [],
    templates = []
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
    if (kind !== 'customer')
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, base],
      )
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
  const template = async (kind = 'intake', state = 'draft') => {
    const id = randomUUID()
    templates.push(id)
    await q.query(`insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}',$4)`, [
      id,
      kind,
      't' + id.slice(0, 8),
      state,
    ])
    return id
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      base,
      tag + 'b',
    ])
    for (const [id, c] of [
      [adminRole, 'adm'],
      [deptRole, 'dep'],
    ])
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [id, `${c}-${tag}`])
    for (const op of ['get_questions', 'get_questions_id', 'post_questions'])
      for (const [role, scope] of [
        [adminRole, 'organization'],
        [deptRole, 'department'],
      ])
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
          [randomUUID(), role, op, scope],
        )
    const admin = await account('admin'),
      narrow = await account('narrow'),
      nobody = await account('nobody'),
      cust = await account('c', 'customer')
    await give(admin, adminRole)
    await give(narrow, deptRole)
    const T = await template(),
      T2 = await template(),
      published = await template('intake', 'published'),
      retired = await template('qc', 'retired'),
      workflow = await template('workflow')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/questions'
    const call = (path, method, u, body, k) => {
      if (k) keys.push(k)
      return fetch(url + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(k ? { 'idempotency-key': k } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    let pos = 0
    const mk = (o = {}) => ({
      template: T,
      code: 'q' + randomBytes(3).toString('hex'),
      position: pos++,
      label_en: 'Mileage',
      label_ar: 'المسافة',
      kind: 'number',
      required: true,
      critical: false,
      ...o,
    })
    const post = (body, u = admin, k = randomUUID()) => call('', 'POST', u, body, k)
    const refuse = async (body, status, code) => {
      const r = await post(body)
      assert.deepEqual(
        [r.status, (await r.json()).code],
        [status, code],
        JSON.stringify(body).slice(0, 120),
      )
    }

    // Access.
    assert.equal((await call('', 'GET')).status, 401)
    for (const u of [narrow, nobody, cust]) {
      assert.equal((await call('', 'GET', u)).status, 403)
      assert.equal((await post(mk(), u)).status, 403)
      assert.equal((await call('/' + randomUUID(), 'GET', u)).status, 403)
    }
    assert.equal((await post(mk(), null)).status, 401)

    // Validation.
    const ch = { kind: 'choice', options: ['a', 'b'] }
    for (const bad of [
      null,
      {},
      mk({ extra: 1 }),
      mk({ template: 'x' }),
      mk({ code: ' ' }),
      mk({ position: -1 }),
      mk({ position: 1.5 }),
      mk({ label_en: '' }),
      mk({ label_ar: 3 }),
      mk({ kind: 'slider' }),
      mk({ required: 'yes' }),
      mk({ critical: undefined }),
      mk({ options: ['a', 'b'] }),
      mk({ kind: 'choice' }),
      mk({ kind: 'choice', options: ['a'] }),
      mk({ kind: 'choice', options: ['a', 'a'] }),
      mk({ kind: 'choice', options: ['a', ''] }),
      mk({ condition: {} }),
      mk({ condition: { question_code: 'x', operator: 'gt', values: ['1'] } }),
      mk({ condition: { question_code: 'x', operator: 'eq' } }),
      mk({ condition: { question_code: 'x', operator: 'eq', values: ['1', '2'] } }),
      mk({ condition: { question_code: 'x', operator: 'in', values: [] } }),
      mk({ condition: { question_code: 'x', operator: 'answered', values: ['1'] } }),
      mk({ condition: { question_code: 'x', operator: 'eq', values: ['1'], extra: 1 } }),
    ])
      assert.equal((await post(bad)).status, 400, JSON.stringify(bad).slice(0, 120))
    assert.equal((await call('', 'POST', admin, mk())).status, 400, 'key required')
    for (const bad of ['?template=x', '?limit=0', '?cursor=zz'])
      assert.equal((await call(bad, 'GET', admin)).status, 400, bad)

    // Template rules.
    await refuse(mk({ template: randomUUID() }), 422, 'UNKNOWN_TEMPLATE')
    await refuse(mk({ template: published }), 422, 'TEMPLATE_NOT_DRAFT')
    await refuse(mk({ template: retired }), 422, 'TEMPLATE_NOT_DRAFT')
    await refuse(mk({ template: workflow }), 422, 'TEMPLATE_HAS_NO_QUESTIONS')
    assert.equal(
      (await q.query('select count(*)::int c from question where template=any($1)', [templates])).rows[0]
        .c,
      0,
    )

    // Create, replay, conflict.
    const first = mk({ code: 'mileage', position: 0, critical: true })
    pos = 1
    const k = randomUUID()
    const r = await post(first, admin, k)
    assert.equal(r.status, 200)
    const rec = await r.json()
    assert.deepEqual([rec.version, rec.state], [1, 'active'])
    assert.equal(r.headers.get('etag'), '"1"')
    assert.deepEqual(await (await post(first, admin, k)).json(), rec, 'replay')
    assert.equal((await post(mk(), admin, k)).status, 409)
    await refuse({ ...first, position: 50 }, 409, 'DUPLICATE_QUESTION')
    await refuse(mk({ position: 0 }), 409, 'DUPLICATE_POSITION')
    assert.equal((await post({ ...first, template: T2 })).status, 200, 'same code in another template')

    // Choices and conditions. A condition looks at an earlier question only.
    const kind = await (await post(mk({ code: 'kind', ...ch, required: false }))).json()
    const kindPos = (await q.query('select position from question where id=$1', [kind.id])).rows[0]
      .position
    const cond = (o) => ({ question_code: 'kind', operator: 'eq', values: ['a'], ...o })
    const dep = await post(mk({ code: 'why', kind: 'text', condition: cond() }))
    assert.equal(dep.status, 200)
    await refuse(
      mk({ code: 'w2', condition: cond({ question_code: 'missing' }) }),
      422,
      'INVALID_CONDITION',
    )
    await refuse(mk({ code: 'w3', condition: cond({ values: ['zzz'] }) }), 422, 'INVALID_CONDITION')
    await refuse(
      mk({
        code: 'w4',
        position: kindPos - 0.5 >= 0 ? kindPos + 1000 : 0,
        condition: cond({ question_code: 'w4' }),
      }),
      422,
      'INVALID_CONDITION',
    )
    // An earlier-positioned question cannot depend on a later one.
    await refuse(
      mk({ code: 'early', position: 99999, condition: cond({ question_code: 'late' }) }),
      422,
      'INVALID_CONDITION',
    )
    const late = await post(mk({ code: 'late', position: 2000 }))
    assert.equal(late.status, 200)
    await refuse(
      mk({
        code: 'early2',
        position: 1999,
        condition: cond({ question_code: 'late', operator: 'answered', values: undefined }),
      }),
      422,
      'INVALID_CONDITION',
    )
    const ans = await post(
      mk({ code: 'after', position: 2001, condition: { question_code: 'late', operator: 'answered' } }),
    )
    assert.equal(ans.status, 200)

    // Read back.
    const got = await call('/' + kind.id, 'GET', admin)
    assert.equal(got.status, 200)
    assert.equal(got.headers.get('cache-control'), 'no-store')
    assert.equal(got.headers.get('etag'), '"1"')
    const row = await got.json()
    assert.deepEqual(row.options, ['a', 'b'])
    assert.equal('condition' in row, false)
    const plain = await (await call('/' + rec.id, 'GET', admin)).json()
    assert.deepEqual(
      ['options' in plain, 'condition' in plain, plain.critical],
      [false, false, true],
      'the admin sees critical',
    )
    const why = await (await call('/' + (await dep.json()).id, 'GET', admin)).json()
    assert.deepEqual(why.condition, cond())
    assert.equal((await call('/' + randomUUID(), 'GET', admin)).status, 404)
    assert.equal((await call('/nope', 'GET', admin)).status, 400)

    // Listing.
    const list = await (await call('?template=' + T + '&limit=100', 'GET', admin)).json()
    assert.equal(list.items.length, 5)
    assert.ok(list.items.every((x) => x.template === T))
    const p1 = await (await call('?template=' + T + '&limit=2', 'GET', admin)).json()
    assert.equal(p1.items.length, 2)
    assert.ok(p1.next_cursor)
    assert.equal(
      (await call('?cursor=' + encodeURIComponent(p1.next_cursor), 'GET', admin)).status,
      400,
      'bound to its filter',
    )
    const seen = []
    let cursor
    for (let i = 0; i < 10; i++) {
      const pg = await (
        await call(
          '?template=' + T + '&limit=2' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
          'GET',
          admin,
        )
      ).json()
      seen.push(...pg.items.map((x) => x.id))
      cursor = pg.next_cursor
      if (!cursor) break
    }
    assert.deepEqual(seen.sort(), list.items.map((x) => x.id).sort())

    // Concurrent creates of one code: one row.
    const same = mk({ code: 'race', template: T2, position: 700 })
    const res = await Promise.all([post(same), post(same), post(same)])
    assert.deepEqual(res.map((x) => x.status).sort(), [200, 409, 409])
    // A published template takes no more, and the first rows stay.
    await q.query(`update template set state='published' where id=$1`, [T2])
    await refuse(mk({ template: T2, code: 'late2' }), 422, 'TEMPLATE_NOT_DRAFT')
    assert.ok(
      (
        await q.query(
          `select count(*)::int c from audit_event where action='question_create' AND actor=$1`,
          [admin.p],
        )
      ).rows[0].c >= 6,
    )

    // Grants are live.
    await q.query(`update grant_rule set active=false where role=$1 AND operation='post_questions'`, [
      adminRole,
    ])
    assert.equal((await post(mk())).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run(`delete from audit_event where actor=any($1)`, [made])
    await run('delete from question where template=any($1)', [templates])
    await run('delete from template where id=any($1)', [templates])
    await run('delete from staff_role where role=any($1)', [[adminRole, deptRole]])
    await run('delete from grant_rule where role=any($1)', [[adminRole, deptRole]])
    await run('delete from role where id=any($1)', [[adminRole, deptRole]])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=$1', [base])
    await q.end().catch(() => {})
  }
})
