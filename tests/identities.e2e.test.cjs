require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const c = require('../dist/modules/identity/domain/rules/credentials.rules')

test('identities: invite and disable', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'id' + randomUUID().slice(0, 8),
    base = randomUUID(),
    adminRole = randomUUID(),
    narrowRole = randomUUID(),
    workRole = randomUUID(),
    ops = ['post_identities', 'post_identities_id_disable'],
    made = [],
    keys = [],
    mails = []
  let app,
    down = false
  const account = async (name, { kind = 'staff', state = 'active' } = {}) => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID()
    made.push(p)
    await q.query(
      `insert into principal(id,kind,login,phone,password_hash,state) values($1,$2,$3,$4,$5,$6)`,
      [
        p,
        kind,
        kind === 'customer' ? null : `${name}-${tag}`,
        kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
        kind === 'customer' ? null : await c.hashPassword('long-enough-password'),
        state,
      ],
    )
    if (kind !== 'customer')
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, base],
      )
    const sid = randomUUID()
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [sid, p, c.tokenHash(token)],
    )
    return { p, token, staff, sid, login: `${name}-${tag}` }
  }
  const give = (u, role, extra = '') =>
    q.query(
      `insert into staff_role(id,staff,role,starts,ends) values($1,$2,$3,${extra || "now()-interval '1 day',NULL"})`,
      [randomUUID(), u.staff, role],
    )
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'d','D',true)`, [
      base,
      tag + 'base',
    ])
    for (const [id, code] of [
      [adminRole, 'adm'],
      [narrowRole, 'nar'],
      [workRole, 'work'],
    ])
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        id,
        `${code}-${tag}`,
      ])
    for (const o of ops) {
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'organization',true)`,
        [randomUUID(), adminRole, o],
      )
      await q.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'department',true)`,
        [randomUUID(), narrowRole, o],
      )
    }
    const admin = await account('admin'),
      narrow = await account('narrow'),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    await give(admin, adminRole)
    await give(narrow, narrowRole)
    app = await createApp({
      codeSender: { async send() {} },
      invitationSender: {
        async send(email, token) {
          if (down) throw new Error('down')
          mails.push({ email, token })
        },
      },
    })
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1/'
    const call = (path, body, u, k, match) => {
      if (k) keys.push(k)
      return fetch(root + path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(k ? { 'idempotency-key': k } : {}),
          ...(match ? { 'if-match': match } : {}),
        },
        body: JSON.stringify(body),
      })
    }
    const invite = (body, k = randomUUID(), u = admin) => call('identities', body, u, k)
    const mk = (name, extra = {}) => ({
      login: `${name}-${tag}`,
      email: `${name}-${tag}@example.test`,
      kind: 'staff',
      ...extra,
    })
    const disable = (id, body, k = randomUUID(), match = '"1"', u = admin) =>
      call(`identities/${id}/disable`, body, u, k, match)
    const principals = async (like) =>
      (await q.query(`select count(*)::int n from principal where login like $1`, [like])).rows[0].n

    for (const u of [null, narrow, nobody, cust]) {
      const want = u ? 403 : 401
      assert.equal((await invite(mk('x'), randomUUID(), u)).status, want)
      assert.equal((await disable(randomUUID(), { reason: 'r' }, randomUUID(), '"1"', u)).status, want)
    }
    assert.equal(await principals('x-' + tag), 0)
    assert.equal(mails.length, 0)

    // Create: strict input, then an inactive identity with a hashed invitation sent to the email.
    for (const b of [
      {},
      mk('a', { extra: 1 }),
      mk('a', { kind: 'customer' }),
      mk('a', { login: 'ab' }),
      mk('a', { login: 'has space' }),
      mk('a', { email: 'nope' }),
      mk('a', { email: 5 }),
    ])
      assert.equal((await invite(b)).status, 400)
    assert.equal((await call('identities', mk('a'), admin)).status, 400, 'key required')

    const k1 = randomUUID(),
      body1 = mk('alice', { login: `Alice-${tag}`.toUpperCase(), email: ` Alice-${tag}@Example.test ` })
    let r = await invite(body1, k1)
    assert.equal(r.status, 200)
    const alice = await r.json()
    assert.deepEqual(Object.keys(alice).sort(), ['correlation', 'id', 'state', 'version'])
    assert.deepEqual([alice.version, alice.state], [1, 'pending'])
    assert.equal(r.headers.get('etag'), '"1"')
    const row = (
      await q.query('select kind,login,email,state,password_hash from principal where id=$1', [alice.id])
    ).rows[0]
    assert.deepEqual(row, {
      kind: 'staff',
      login: `alice-${tag}`,
      email: `alice-${tag}@example.test`,
      state: 'pending',
      password_hash: null,
    })
    assert.equal(mails.length, 1)
    assert.equal(mails[0].email, `alice-${tag}@example.test`)
    const inv = (
      await q.query(`select token_hash,purpose,used_at,expires_at from invitation where actor=$1`, [
        alice.id,
      ])
    ).rows
    assert.equal(inv.length, 1)
    assert.equal(inv[0].token_hash, c.tokenHash(mails[0].token))
    assert.equal(inv[0].purpose, 'activation')
    const days = (new Date(inv[0].expires_at) - Date.now()) / 86400000
    assert.ok(days > 6.9 && days <= 7)
    assert.equal(
      (
        await q.query(
          `select 1 from audit_event where actor=$1 AND action='identity_create' AND target=$2`,
          [admin.p, alice.id],
        )
      ).rowCount,
      1,
    )

    // Replays return the saved receipt without a second email. Other content conflicts.
    assert.deepEqual(await (await invite(body1, k1)).json(), alice)
    assert.equal(mails.length, 1)
    assert.equal((await invite(mk('bob'), k1)).status, 409)

    // Duplicates by login or email, in either role, are refused and keep the key.
    const k2 = randomUUID()
    for (const b of [
      mk('alice'),
      mk('carol', { email: `alice-${tag}@example.test` }),
      mk('carol', { login: `alice-${tag}@example.test`.replace('@example.test', '') }),
    ]) {
      const dup = await invite(b, k2)
      assert.equal(dup.status, 409)
      assert.equal((await dup.json()).code, 'DUPLICATE_IDENTITY')
    }
    assert.equal(mails.length, 1)

    // A failed send creates nothing and keeps the key.
    down = true
    assert.equal((await invite(mk('dave'), k2)).status, 503)
    down = false
    assert.equal(await principals('dave-' + tag), 0)
    assert.equal((await invite(mk('dave'), k2)).status, 200, 'the refused attempts kept the key')

    // Two simultaneous creations of one login: one wins.
    const race = await Promise.all([
      invite(mk('erin')),
      invite(mk('erin', { email: `erin2-${tag}@example.test` })),
    ])
    assert.deepEqual(race.map((x) => x.status).sort(), [200, 409])

    // The invitation works once HR links a personnel record, and not before.
    const act = (token) =>
      call(
        'auth/activate',
        { invitation: token, password: 'a-sufficiently-long-password' },
        null,
        randomUUID(),
      )
    assert.equal((await act(mails[0].token)).status, 401, 'no personnel record yet')
    made.push(alice.id)
    await q.query(
      `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'Alice','+201000000001',$4,'t','employee','2020-01-01',true)`,
      [randomUUID(), alice.id, 'E-alice-' + tag, base],
    )
    assert.equal((await act(mails[0].token)).status, 200, 'activation works once personnel is linked')

    // Disable: target with roles, sessions, push device, tasks and open codes.
    const target = await account('target')
    await give(target, workRole, "now()-interval '1 day',now()+interval '3 day'")
    await give(target, workRole, "now()+interval '5 day',NULL")
    const s2 = randomUUID()
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d2',$3,now()+interval '1 hour')`,
      [s2, target.p, c.tokenHash(randomBytes(8).toString('hex'))],
    )
    await q.query(
      `insert into push_device(id,actor,session,platform,token_cipher) values($1,$2,$3,'ios','x')`,
      [randomUUID(), target.p, target.sid],
    )
    await q.query(
      `insert into invitation(id,actor,purpose,token_hash,expires_at) values($1,$2,'recovery',$3,now()+interval '1 hour')`,
      [randomUUID(), target.p, c.tokenHash('r' + tag)],
    )
    await q.query(
      `insert into challenge(id,actor,phone,purpose,code_hash,expires_at,attempts) values($1,$2,'+201000000000','login','x',now()+interval '5 minutes',0)`,
      [randomUUID(), target.p],
    )
    const task = async (owner, state) => {
      const id = randomUUID()
      await q.query(
        `insert into task(id,department,role,kind,target_type,target,owner,claimed,state) values($1,$2,$3,'k','t',$4,$5,${owner ? 'now()' : 'NULL'},$6)`,
        [id, base, workRole, randomUUID(), owner, state],
      )
      return id
    }
    const claimed = await task(target.staff, 'claimed'),
      submitted = await task(target.staff, 'submitted'),
      others = await task(admin.staff, 'claimed')

    for (const [b, m, k] of [
      [{}, '"1"'],
      [{ reason: ' ' }, '"1"'],
      [{ reason: 'r', x: 1 }, '"1"'],
      [{ reason: 'r' }, null],
      [{ reason: 'r' }, '1'],
      [{ reason: 'r' }, '"1"', null],
    ])
      assert.equal(
        (
          await call(
            `identities/${target.p}/disable`,
            b,
            admin,
            k === null ? undefined : randomUUID(),
            m,
          )
        ).status,
        400,
      )
    assert.equal(
      (await call('identities/nope/disable', { reason: 'r' }, admin, randomUUID(), '"1"')).status,
      400,
    )
    assert.equal((await disable(randomUUID(), { reason: 'r' })).status, 404)
    assert.equal(
      (await disable(cust.p, { reason: 'r' })).status,
      404,
      'customers are not identities here',
    )
    assert.equal((await disable(target.p, { reason: 'r' }, randomUUID(), '"9"')).status, 412)
    assert.equal((await disable(admin.p, { reason: 'r' })).status, 422)
    assert.equal(
      (await q.query('select state from principal where id=$1', [target.p])).rows[0].state,
      'active',
    )

    const dk = randomUUID()
    r = await disable(target.p, { reason: 'left the company' }, dk)
    assert.equal(r.status, 200)
    const rc = await r.json()
    assert.deepEqual([rc.id, rc.version, rc.state], [target.p, 2, 'suspended'])
    assert.equal(r.headers.get('etag'), '"2"')
    // The assignment that had not started is voided by ending it at its own start.
    assert.equal(
      (
        await q.query('select count(*)::int n from staff_role where staff=$1 AND ends=starts', [
          target.staff,
        ])
      ).rows[0].n,
      1,
    )
    assert.equal(
      (await q.query('select state from principal where id=$1', [target.p])).rows[0].state,
      'suspended',
    )
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from staff_role where staff=$1 AND starts<=now() AND (ends IS NULL OR ends>now())`,
          [target.staff],
        )
      ).rows[0].n,
      0,
    )
    assert.equal(
      (
        await q.query(
          'select count(*)::int n from session_record where actor=$1 AND revoked_at IS NULL',
          [target.p],
        )
      ).rows[0].n,
      0,
    )
    assert.equal(
      (
        await q.query('select count(*)::int n from push_device where actor=$1 AND revoked_at IS NULL', [
          target.p,
        ])
      ).rows[0].n,
      0,
    )
    assert.equal(
      (
        await q.query(`select count(*)::int n from invitation where actor=$1 AND expires_at>now()`, [
          target.p,
        ])
      ).rows[0].n,
      0,
    )
    assert.equal(
      (
        await q.query(`select count(*)::int n from challenge where actor=$1 AND expires_at>now()`, [
          target.p,
        ])
      ).rows[0].n,
      0,
    )
    const t = async (id) =>
      (await q.query('select state,owner,claimed from task where id=$1', [id])).rows[0]
    assert.deepEqual(await t(claimed), { state: 'queued', owner: null, claimed: null })
    assert.equal((await t(submitted)).state, 'submitted', 'submitted work stays with the manager review')
    assert.equal((await t(others)).state, 'claimed')
    const audit = (
      await q.query(
        `select before_data,after_data,reason from audit_event where action='identity_disable' AND target=$1`,
        [target.p],
      )
    ).rows[0]
    assert.deepEqual(audit.before_data, { state: 'active' })
    assert.deepEqual(audit.after_data, {
      state: 'suspended',
      roles_ended: 2,
      sessions_revoked: 2,
      tasks_requeued: 1,
    })
    assert.equal(audit.reason, 'left the company')
    const me = await fetch(root + 'auth/me', { headers: { authorization: 'Bearer ' + target.token } })
    assert.equal(me.status, 401)
    const login = await call(
      'auth/staff',
      { login: target.login, password: 'long-enough-password' },
      null,
      randomUUID(),
    )
    assert.equal(login.status, 401)

    // Replay returns the saved receipt. Disabled identities cannot be disabled again.
    assert.deepEqual(await (await disable(target.p, { reason: 'left the company' }, dk)).json(), rc)
    assert.equal((await disable(target.p, { reason: 'other' }, dk)).status, 409)
    const again = await disable(target.p, { reason: 'again' }, randomUUID(), '"2"')
    assert.equal(again.status, 409)
    assert.equal((await again.json()).code, 'INVALID_STATE')

    // A pending identity can be cancelled, which kills its invitation.
    const gone = await disable(
      alice.id,
      { reason: 'offer withdrawn' },
      randomUUID(),
      '"' +
        (await q.query('select version from principal where id=$1', [alice.id])).rows[0].version +
        '"',
    )
    assert.equal(gone.status, 200)
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from invitation where actor=$1 AND used_at IS NULL AND expires_at>now()`,
          [alice.id],
        )
      ).rows[0].n,
      0,
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const ids = (
      await q
        .query('select id from principal where login like $1', ['%-' + tag])
        .catch(() => ({ rows: [] }))
    ).rows.map((x) => x.id)
    const all = [...new Set([...made, ...ids])]
    await run('delete from task where department=$1', [base])
    await run('delete from audit_event where actor=any($1) OR target=any($1)', [all])
    await run('delete from push_device where actor=any($1)', [all])
    await run('delete from challenge where actor=any($1)', [all])
    await run('delete from invitation where actor=any($1)', [all])
    await run('delete from staff_role where staff in (select id from staff where actor=any($1))', [all])
    await run('delete from grant_rule where role=any($1)', [[adminRole, narrowRole, workRole]])
    await run('delete from role where id=any($1)', [[adminRole, narrowRole, workRole]])
    await run('delete from session_record where actor=any($1)', [all])
    await run('delete from staff where actor=any($1)', [all])
    await run('delete from principal where id=any($1)', [all])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from department where id=$1', [base])
    await q.end().catch(() => {})
  }
})
