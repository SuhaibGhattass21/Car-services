require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('staff records: scoped reads, validated create, suspend', { timeout: 90000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'st' + randomUUID().slice(0, 8),
    base = randomUUID(),
    other = randomUUID(),
    idle = randomUUID(),
    orgRole = randomUUID(),
    deptRole = randomUUID(),
    ownRole = randomUUID(),
    workRole = randomUUID(),
    roles = [orgRole, deptRole, ownRole, workRole],
    ops = ['get_staff', 'get_staff_id', 'post_staff', 'post_staff_id_suspend'],
    made = [],
    keys = []
  let app,
    n = 0
  const phone = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
  // A principal, optionally with a staff record and a live session.
  const account = async (name, o = {}) => {
    const { kind = 'staff', dept = base, record = true, state = 'active' } = o
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,$5)`, [
      p,
      kind,
      kind === 'customer' ? null : `${name}-${tag}`,
      kind === 'customer' ? phone() : null,
      state,
    ])
    if (record)
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,$4,'+201000000000',$5,'t',$6,'2020-01-01',true)`,
        [
          staff,
          p,
          'E' + name + tag,
          'Name ' + name,
          dept,
          kind === 'contractor' ? 'contractor' : 'employee',
        ],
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
  try {
    await q.connect()
    for (const [id, code] of [
      [base, 'base'],
      [other, 'other'],
    ])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [id, tag + code],
      )
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',false)`, [
      idle,
      tag + 'idle',
    ])
    for (const id of roles)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        id,
        `r${n++}-${tag}`,
      ])
    for (const o of ops)
      for (const [role, scope] of [
        [orgRole, 'organization'],
        [deptRole, 'department'],
        [ownRole, 'own'],
      ])
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
          [randomUUID(), role, o, scope],
        )
    const admin = await account('admin'),
      narrow = await account('narrow'),
      solo = await account('solo'),
      peer = await account('peer'),
      away = await account('away', { dept: other }),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer', record: false })
    await give(admin, orgRole)
    await give(narrow, deptRole)
    await give(solo, ownRole)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/staff'
    const call = (path, method, u, body, k, extra = {}) => {
      if (k) keys.push(k)
      return fetch(url + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(k ? { 'idempotency-key': k } : {}),
          ...extra,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const hire = async (name, o = {}) => {
      const p = await account(name, { record: false, ...o })
      return p
    }
    const mk = (who, extra = {}) => ({
      actor: who.p,
      employee_no: 'N' + n++ + tag,
      full_name: '  New Person ',
      phone: '+201112223334',
      department: base,
      job_title: 'Technician',
      employment: 'employee',
      start_date: '2026-01-15',
      active: true,
      ...extra,
    })

    // Sessions and grants. Customers and ungranted staff are refused everywhere.
    const probe = [
      ['', 'GET'],
      ['/' + base, 'GET'],
      ['', 'POST', mk(nobody)],
      ['/' + base + '/suspend', 'POST', { reason: 'x' }],
    ]
    for (const [path, method, body] of probe)
      assert.equal(
        (
          await call(path, method, null, body, method === 'POST' ? randomUUID() : undefined, {
            'if-match': '"1"',
          })
        ).status,
        401,
      )
    for (const u of [nobody, cust])
      for (const [path, method, body] of probe)
        assert.equal(
          (
            await call(path, method, u, body, method === 'POST' ? randomUUID() : undefined, {
              'if-match': '"1"',
            })
          ).status,
          403,
        )
    // Department and own scope read but never write.
    for (const u of [narrow, solo]) {
      const hireling = await hire('w' + n)
      assert.equal((await call('', 'POST', u, mk(hireling), randomUUID())).status, 403)
      assert.equal(
        (
          await call('/' + peer.staff + '/suspend', 'POST', u, { reason: 'x' }, randomUUID(), {
            'if-match': '"1"',
          })
        ).status,
        403,
      )
    }

    // Input is strict.
    const fresh = await hire('v')
    for (const bad of [
      {},
      mk(fresh, { extra: 1 }),
      mk(fresh, { actor: 'nope' }),
      mk(fresh, { phone: '0100' }),
      mk(fresh, { employment: 'intern' }),
      mk(fresh, { active: 'yes' }),
      mk(fresh, { start_date: '2026-02-30' }),
      mk(fresh, { start_date: '2026-03-01', end_date: '2026-02-01' }),
      mk(fresh, { employee_no: ' ' }),
      mk(fresh, { contact: '' }),
      mk(fresh, { manager: 'x' }),
    ])
      assert.equal((await call('', 'POST', admin, bad, randomUUID())).status, 400)
    assert.equal((await call('', 'POST', admin, mk(fresh))).status, 400, 'key required')
    assert.equal((await call('/nope', 'GET', admin)).status, 400)
    for (const qs of ['?limit=0', '?x=1', '?department=zz', '?manager=1', '?cursor=zz'])
      assert.equal((await call(qs, 'GET', admin)).status, 400, qs)
    assert.equal((await q.query('select 1 from staff where actor=$1', [fresh.p])).rowCount, 0)

    // Refused references leave nothing behind and keep the key usable.
    const kr = randomUUID()
    const ghost = { p: randomUUID() }
    assert.equal((await call('', 'POST', admin, mk(ghost), kr)).status, 422, 'no such identity')
    assert.equal((await call('', 'POST', admin, mk(cust), kr)).status, 422, 'customer is not staff')
    const contractor = await hire('k', { kind: 'contractor' })
    assert.equal((await call('', 'POST', admin, mk(contractor), kr)).status, 422, 'employment mismatch')
    assert.equal((await call('', 'POST', admin, mk(fresh, { department: idle }), kr)).status, 422)
    assert.equal(
      (await call('', 'POST', admin, mk(fresh, { department: randomUUID() }), kr)).status,
      422,
    )
    assert.equal((await call('', 'POST', admin, mk(fresh, { manager: randomUUID() }), kr)).status, 422)
    const gone = await hire('g', { state: 'suspended' })
    assert.equal(
      (await call('', 'POST', admin, mk(gone), kr)).status,
      422,
      'disabled identity cannot be active',
    )
    assert.equal((await q.query('select 1 from dedup where key=$1', [kr])).rowCount, 0)

    // Create, with a manager, and read back.
    const k1 = randomUUID()
    const body1 = mk(fresh, { manager: peer.staff, contact: 'desk 4', end_date: '2027-01-15' })
    let r = await call('', 'POST', admin, body1, k1)
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([rc.version, rc.state], [1, 'active'])
    assert.equal(r.headers.get('etag'), '"1"')
    const replay = await (await call('', 'POST', admin, body1, k1)).json()
    assert.deepEqual(replay, rc, 'replay returns the first receipt')
    assert.equal((await call('', 'POST', admin, { ...body1, job_title: 'Other' }, k1)).status, 409)
    assert.equal((await q.query('select 1 from staff where actor=$1', [fresh.p])).rowCount, 1)
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='staff_create' AND target=$2`,
          [admin.p, rc.id],
        )
      ).rowCount,
      1,
    )
    // An identity or employee number can have one record. The failed attempt keeps its key.
    const kd = randomUUID()
    assert.equal((await call('', 'POST', admin, mk(fresh), kd)).status, 409)
    const second = await hire('s')
    assert.equal(
      (await call('', 'POST', admin, mk(second, { employee_no: body1.employee_no }), kd)).status,
      409,
    )
    assert.equal((await call('', 'POST', admin, mk(second), kd)).status, 200, 'key was not spent')
    // An inactive record may be created for a disabled identity.
    const off = await (await call('', 'POST', admin, mk(gone, { active: false }), randomUUID())).json()
    assert.equal(off.state, 'inactive')

    r = await call('/' + rc.id, 'GET', admin)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('etag'), '"1"')
    const rec = await r.json()
    assert.deepEqual(Object.keys(rec).sort(), [
      'active',
      'actor',
      'contact',
      'created_at',
      'department',
      'employee_no',
      'employment',
      'end_date',
      'full_name',
      'id',
      'job_title',
      'manager',
      'phone',
      'start_date',
      'updated_at',
      'version',
    ])
    assert.deepEqual(
      [rec.full_name, rec.start_date, rec.end_date, rec.manager, rec.contact],
      ['New Person', '2026-01-15', '2027-01-15', peer.staff, 'desk 4'],
    )
    const lean = await (await call('/' + peer.staff, 'GET', admin)).json()
    for (const k of ['contact', 'manager', 'end_date'])
      assert.ok(!(k in lean), k + ' omitted when empty')

    // Scoped reads. Organization sees all, department its own, own only itself. Out of scope is 404.
    assert.equal((await call('/' + peer.staff, 'GET', narrow)).status, 200)
    assert.equal((await call('/' + away.staff, 'GET', narrow)).status, 404)
    assert.equal((await call('/' + away.staff, 'GET', admin)).status, 200)
    assert.equal((await call('/' + solo.staff, 'GET', solo)).status, 200)
    assert.equal((await call('/' + peer.staff, 'GET', solo)).status, 404)
    const ids = async (u, qs = '') => {
      const seen = []
      let cursor
      do {
        const page = await (
          await call('?limit=2' + qs + (cursor ? '&cursor=' + cursor : ''), 'GET', u)
        ).json()
        seen.push(...page.items.map((i) => i.id))
        cursor = page.next_cursor
      } while (cursor)
      assert.equal(new Set(seen).size, seen.length)
      return seen
    }
    const all = await ids(admin)
    for (const id of [admin.staff, away.staff, rc.id]) assert.ok(all.includes(id))
    const mine = await ids(narrow)
    assert.ok(mine.includes(peer.staff) && mine.includes(rc.id) && !mine.includes(away.staff))
    assert.deepEqual(await ids(solo), [solo.staff])
    assert.deepEqual(await ids(admin, '&actor=' + away.p), [away.staff])
    assert.deepEqual(await ids(admin, '&manager=' + peer.staff), [rc.id])
    assert.ok(!(await ids(admin, '&department=' + base)).includes(away.staff))
    assert.deepEqual(await ids(narrow, '&department=' + other), [], 'filters never widen scope')
    const first = await (
      await call('?limit=1&manager=' + peer.staff + '&department=' + base, 'GET', admin)
    ).json()
    assert.equal(first.items.length, 1)
    const c1 = (await (await call('?limit=1', 'GET', admin)).json()).next_cursor
    assert.equal((await call('?limit=1&department=' + base + '&cursor=' + c1, 'GET', admin)).status, 400)

    // Suspend needs the current version, a reason and a key. It cannot hit yourself.
    const sk = randomUUID()
    const victim = await account('victim')
    await give(victim, workRole)
    const claimed = randomUUID(),
      theirs = randomUUID()
    for (const [id, owner] of [
      [claimed, victim.staff],
      [theirs, admin.staff],
    ])
      await q.query(
        `insert into task(id,department,role,kind,target_type,target,owner,claimed,state) values($1,$2,$3,'k','t',$4,$5,now(),'claimed')`,
        [id, base, workRole, randomUUID(), owner],
      )
    const sus = (id, u, version, reason = 'left', k = sk) =>
      call(
        '/' + id + '/suspend',
        'POST',
        u,
        reason === null ? {} : { reason },
        k,
        version === null ? {} : { 'if-match': `"${version}"` },
      )
    assert.equal((await sus(victim.staff, admin, null)).status, 400, 'If-Match required')
    assert.equal((await sus(victim.staff, admin, 1, null)).status, 400, 'reason required')
    assert.equal((await sus('nope', admin, 1)).status, 400)
    assert.equal((await sus(randomUUID(), admin, 1)).status, 404)
    assert.equal((await sus(victim.staff, admin, 7)).status, 412)
    assert.equal((await sus(admin.staff, admin, 1)).status, 422, 'self')
    assert.equal(
      (await q.query('select active from staff where id=$1', [victim.staff])).rows[0].active,
      true,
    )
    assert.equal(
      (await call('/' + victim.staff, 'GET', victim)).status,
      403,
      'victim has no grant, still signed in',
    )

    r = await sus(victim.staff, admin, 1)
    assert.equal(r.status, 200)
    const sr = await r.json()
    assert.deepEqual([sr.id, sr.version, sr.state], [victim.staff, 2, 'suspended'])
    assert.equal(r.headers.get('etag'), '"2"')
    assert.deepEqual(await (await sus(victim.staff, admin, 1)).json(), sr, 'replay')
    assert.equal((await sus(victim.staff, admin, 1, 'other')).status, 409, 'same key, other content')
    assert.equal(
      (await sus(victim.staff, admin, 2, 'again', randomUUID())).status,
      409,
      'already inactive',
    )
    const after = (
      await q.query(
        `select s.active,s.version,p.state,(select count(*) from session_record where actor=p.id and revoked_at is null)::int live,
 (select count(*) from staff_role where staff=s.id and (ends is null or ends>now()))::int roles
 from staff s join principal p on p.id=s.actor where s.id=$1`,
        [victim.staff],
      )
    ).rows[0]
    assert.deepEqual(after, { active: false, version: 2, state: 'suspended', live: 0, roles: 0 })
    const t = await q.query(`select id,state,owner from task where id=any($1)`, [[claimed, theirs]])
    const byId = Object.fromEntries(t.rows.map((x) => [x.id, x]))
    assert.deepEqual(
      [byId[claimed].state, byId[claimed].owner],
      ['queued', null],
      'claimed work requeued',
    )
    assert.equal(byId[theirs].state, 'claimed', 'other people keep their work')
    assert.equal((await call('/' + admin.staff, 'GET', victim)).status, 401, 'session is gone')
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='staff_suspend' AND target=$2 AND reason='left'`,
          [admin.p, victim.staff],
        )
      ).rowCount,
      1,
    )

    // Grants are live.
    await q.query(`update grant_rule set active=false where role=$1 AND operation='get_staff'`, [
      orgRole,
    ])
    assert.equal((await call('', 'GET', admin)).status, 403)
    assert.equal((await call('/' + rc.id, 'GET', admin)).status, 200)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from task where department=any($1)', [[base, other]])
    await run(
      'delete from audit_event where actor=any($1) OR target in (select id from staff where actor=any($1))',
      [made],
    )
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1) AND manager IS NOT NULL', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=any($1)', [[base, other, idle]])
    await q.end().catch(() => {})
  }
})
