require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'exception records: overrides need reasons, independent votes, and apply once',
  { timeout: 90000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'ex' + randomBytes(4).toString('hex'),
      base = randomUUID(),
      other = randomUUID(),
      roles = {},
      made = [],
      keys = [],
      tasks = [],
      assets = []
    let app
    const role = async (name) => {
      const id = randomUUID()
      roles[name + id] = id
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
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
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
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
    try {
      await q.connect()
      for (const [id, code] of [
        [base, 'a'],
        [other, 'b'],
      ])
        await q.query(
          `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
          [id, tag + code],
        )
      const R = {
        manager: await role('manager'),
        sa: await role('sa'),
        qc: await role('qc'),
        reqr: await role('requester'),
        viewer: await role('viewer'),
      }
      for (const r of [R.manager, R.sa, R.qc]) await grant(r, 'post_approvals', 'department')
      const exOps = [
        'get_exception_records',
        'get_exception_records_id',
        'post_exception_records',
        'post_exception_records_id_apply',
      ]
      for (const op of exOps) await grant(R.manager, op, 'department')
      for (const op of exOps) await grant(R.sa, op, 'organization')
      for (const op of exOps) await grant(R.reqr, op, 'own')
      await grant(R.reqr, 'post_approvals', 'department')
      await grant(R.viewer, 'get_exception_records', 'own')
      await grant(R.viewer, 'get_exception_records_id', 'own')
      const reqr = await account('reqr'),
        mgr = await account('mgr'),
        mgrOther = await account('mgro', { dept: other }),
        sa = await account('sa'),
        qcr = await account('qcr'),
        viewer = await account('viewer'),
        nobody = await account('nobody'),
        cust = await account('c', { kind: 'customer' })
      await give(reqr, R.reqr)
      await give(mgr, R.manager)
      await give(mgrOther, R.manager)
      await give(sa, R.sa)
      await give(qcr, R.qc)
      await give(viewer, R.viewer)
      // The requester also holds a manager capacity, so their own vote exists but must not count.
      await give(reqr, R.manager)

      const task = async () => {
        const id = randomUUID()
        tasks.push(id)
        await q.query(
          `insert into task(id,department,role,kind,target_type,target,state) values($1,$2,$3,'k','t',$4,'queued')`,
          [id, base, R.qc, randomUUID()],
        )
        return id
      }
      const asset = async (owner, state = 'clean') => {
        const id = randomUUID()
        assets.push(id)
        await q.query(
          `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/jpeg',10,'c',$4)`,
          [id, owner, 'k/' + id, state],
        )
        return id
      }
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
            ...(o.match ? { 'if-match': o.match } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      }
      const ex = (path, method, u, body, o) => call('/exception-records' + path, method, u, body, o)
      const ask = (u, body, key = randomUUID()) => ex('', 'POST', u, body, { key })
      const apply = (id, u, version, key = randomUUID(), body) =>
        ex(`/${id}/apply`, 'POST', u, body, {
          key,
          match: version === undefined ? undefined : `"${version}"`,
        })
      const cast = async (u, t, action, decision = 'approve', revision = 1) => {
        const r = await call(
          '/approvals',
          'POST',
          u,
          {
            target_type: 'task',
            target: t,
            revision,
            action,
            decision,
            ...(decision === 'reject' ? { reason: 'no' } : {}),
          },
          { key: randomUUID() },
        )
        assert.equal(r.status, 200, await r.clone().text())
      }
      const refuse = async (r, status, code) => {
        const b = await r.json()
        assert.deepEqual([r.status, b.code], [status, code], JSON.stringify(b))
      }
      const body = (t, o = {}) => ({
        target_type: 'task',
        target: t,
        revision: 1,
        action: 'missing_pin',
        reason: 'GPS was down',
        ...o,
      })

      // Access.
      assert.equal((await ex('', 'GET')).status, 401)
      for (const u of [nobody, cust]) {
        assert.equal((await ex('', 'GET', u)).status, 403)
        assert.equal((await ask(u, body(randomUUID()))).status, 403)
        assert.equal((await apply(randomUUID(), u, 1)).status, 403)
      }
      assert.equal((await ask(null, body(randomUUID()))).status, 401)

      // Validation.
      const T1 = await task()
      for (const bad of [
        null,
        {},
        body(T1, { extra: 1 }),
        body(T1, { target_type: 'planet' }),
        body(T1, { target: 'x' }),
        body(T1, { revision: -1 }),
        body(T1, { action: 'Do It' }),
        body(T1, { reason: ' ' }),
        body(T1, { reason: undefined }),
        body(T1, { evidence: 'x' }),
      ])
        assert.equal((await ask(reqr, bad)).status, 400, JSON.stringify(bad))
      assert.equal((await ex('', 'POST', reqr, body(T1))).status, 400, 'key required')
      for (const bad of ['?state=live', '?requester=x', '?evidence=1', '?limit=0', '?cursor=zz'])
        assert.equal((await ex(bad, 'GET', sa)).status, 400, bad)

      // Create.
      await refuse(await ask(reqr, body(randomUUID())), 422, 'UNKNOWN_TARGET')
      await refuse(await ask(reqr, body(T1, { revision: 5 })), 409, 'STALE_REVISION')
      const mine = await asset(reqr.p),
        theirs = await asset(sa.p),
        dirty = await asset(reqr.p, 'quarantined')
      for (const e of [randomUUID(), theirs, dirty])
        await refuse(await ask(reqr, body(T1, { evidence: e })), 422, 'INVALID_EVIDENCE')
      const k = randomUUID()
      const r1 = await ask(reqr, body(T1, { evidence: mine }), k)
      assert.equal(r1.status, 200)
      const rec = await r1.json()
      assert.deepEqual([rec.version, rec.state], [1, 'pending'])
      assert.deepEqual(await (await ask(reqr, body(T1, { evidence: mine }), k)).json(), rec, 'replay')
      assert.equal((await ask(reqr, body(T1), k)).status, 409, 'same key other content')
      await refuse(await ask(reqr, body(T1, { reason: 'again' })), 409, 'DUPLICATE_PENDING')
      assert.equal(
        (await ask(reqr, body(T1, { action: 'missing_photo' }))).status,
        200,
        'another action',
      )
      const row = await (await ex('/' + rec.id, 'GET', sa)).json()
      assert.deepEqual(
        [row.requester, row.state, row.evidence, row.reason, row.revision],
        [reqr.staff, 'pending', mine, 'GPS was down', 1],
      )
      const plain = await (
        await ex(
          '/' + (await (await ask(reqr, body(T1, { action: 'other_thing' }))).json()).id,
          'GET',
          sa,
        )
      ).json()
      assert.equal('evidence' in plain, false)

      // Apply. The votes decide.
      assert.equal((await apply(rec.id, mgr, undefined)).status, 400, 'If-Match required')
      assert.equal((await apply(rec.id, mgr, 1, randomUUID(), { x: 1 })).status, 400)
      assert.equal((await apply(rec.id, mgr, 9)).status, 412)
      assert.equal((await apply(randomUUID(), mgr, 1)).status, 404)
      await refuse(await apply(rec.id, mgr, 1), 422, 'VOTES_MISSING')
      await refuse(await apply(rec.id, reqr, 1), 422, 'SELF_APPLY')
      // The requester's own vote does not count. A manager of another department is not the relevant manager.
      await cast(reqr, T1, 'missing_pin')
      await cast(mgrOther, T1, 'missing_pin')
      await cast(qcr, T1, 'missing_pin')
      await refuse(await apply(rec.id, mgr, 1), 422, 'VOTES_MISSING')
      await cast(mgr, T1, 'missing_pin')
      const ak = randomUUID()
      const ap = await apply(rec.id, mgr, 1, ak)
      assert.equal(ap.status, 200)
      const arec = await ap.json()
      assert.deepEqual([arec.version, arec.state], [2, 'applied'])
      assert.deepEqual(await (await apply(rec.id, mgr, 1, ak)).json(), arec, 'replay')
      await refuse(await apply(rec.id, mgr, 2), 409, 'INVALID_STATE')
      assert.equal(
        (
          await q.query(
            `select count(*)::int c from audit_event where action='exception_apply' AND target=$1`,
            [rec.id],
          )
        ).rows[0].c,
        1,
        'applied once',
      )

      // A sensitive action needs the manager and the Super Admin, both approving.
      const T2 = await task()
      const sens = await (
        await ask(reqr, body(T2, { action: 'refund', reason: 'customer overcharged' }))
      ).json()
      await refuse(await apply(sens.id, sa, 1), 422, 'VOTES_MISSING')
      await cast(mgr, T2, 'refund')
      await refuse(await apply(sens.id, sa, 1), 422, 'VOTES_MISSING')
      await cast(sa, T2, 'refund')
      assert.deepEqual([(await (await apply(sens.id, mgr, 1)).json()).state], ['applied'])
      // Missing GPS never stands in for a signature override: the votes are per action.
      const sig = await (
        await ask(reqr, body(T2, { action: 'signature_override', reason: 'client left' }))
      ).json()
      await refuse(await apply(sig.id, sa, 1), 422, 'VOTES_MISSING')
      // A refusal ends it.
      const T3 = await task()
      const rej = await (await ask(reqr, body(T3, { action: 'reopen', reason: 'late fix' }))).json()
      await cast(mgr, T3, 'reopen')
      await cast(sa, T3, 'reopen', 'reject')
      const rr = await apply(rej.id, mgr, 1)
      assert.equal(rr.status, 200)
      assert.deepEqual([(await rr.json()).state], ['rejected'])
      await refuse(await apply(rej.id, mgr, 2), 409, 'INVALID_STATE')
      // Other actions need one approving vote.
      const T4 = await task()
      const gen = await (await ask(reqr, body(T4, { action: 'adjust_note' }))).json()
      await refuse(await apply(gen.id, mgr, 1), 422, 'VOTES_MISSING')
      await cast(qcr, T4, 'adjust_note')
      assert.equal((await apply(gen.id, mgr, 1)).status, 200)
      // A record that changed since it was asked about cannot be applied.
      const T5 = await task()
      const old = await (await ask(reqr, body(T5, { action: 'missing_photo' }))).json()
      await cast(mgr, T5, 'missing_photo')
      await q.query(`update task set version=2 where id=$1`, [T5])
      await refuse(await apply(old.id, mgr, 1), 409, 'STALE_REVISION')
      assert.equal(
        (await q.query('select state from exception_record where id=$1', [old.id])).rows[0].state,
        'pending',
      )
      // Two at once: it is applied once.
      const T6 = await task()
      const race = await (await ask(reqr, body(T6))).json()
      await cast(mgr, T6, 'missing_pin')
      const rs = await Promise.all([apply(race.id, mgr, 1), apply(race.id, mgr, 1)])
      assert.deepEqual(rs.map((x) => x.status).sort(), [200, 412])

      // Reach.
      assert.equal((await apply(randomUUID(), mgrOther, 1)).status, 404)
      const T7 = await task()
      const hidden = await (await ask(reqr, body(T7))).json()
      await cast(mgr, T7, 'missing_pin')
      assert.equal((await apply(hidden.id, mgrOther, 1)).status, 404, 'another department')
      assert.equal((await ex('/' + hidden.id, 'GET', mgrOther)).status, 404)
      assert.equal((await ex('/' + hidden.id, 'GET', mgr)).status, 200)
      assert.equal((await ex('/' + hidden.id, 'GET', viewer)).status, 404, 'own scope: not theirs')
      assert.equal((await ex('/' + hidden.id, 'GET', reqr)).status, 200, 'their own')
      const ids = async (u, qs = '') =>
        (await (await ex('?limit=100' + qs, 'GET', u)).json()).items.map((x) => x.id)
      assert.ok((await ids(sa)).includes(hidden.id))
      assert.ok((await ids(mgr)).includes(hidden.id))
      assert.ok(!(await ids(mgrOther)).includes(hidden.id))
      assert.deepEqual(
        (await ids(viewer)).filter((x) => x === hidden.id),
        [],
      )
      assert.ok((await ids(reqr)).includes(hidden.id))
      // Filters.
      assert.ok((await ids(sa, '&state=applied')).includes(rec.id))
      assert.ok(!(await ids(sa, '&state=pending')).includes(rec.id))
      assert.ok((await ids(sa, '&evidence=' + mine)).includes(rec.id))
      assert.deepEqual((await ids(sa, '&evidence=' + mine)).length, 1)
      assert.ok((await ids(sa, '&requester=' + reqr.staff)).includes(hidden.id))
      assert.deepEqual(await ids(mgr, '&requester=' + mgrOther.staff), [], 'filters never widen')
      const p1 = await (await ex('?limit=1', 'GET', sa)).json()
      assert.ok(p1.next_cursor)
      assert.equal(
        (await ex('?state=applied&cursor=' + encodeURIComponent(p1.next_cursor), 'GET', sa)).status,
        400,
      )
      assert.equal((await ex('/nope', 'GET', sa)).status, 400)
      assert.equal((await ex('/' + randomUUID(), 'GET', sa)).status, 404)

      // Grants are live.
      await q.query(
        `update grant_rule set active=false where operation='post_exception_records_id_apply' AND role=$1`,
        [R.manager],
      )
      assert.equal((await apply(hidden.id, mgr, 1)).status, 403)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const ids = Object.values(roles)
      const exs = (
        await q
          .query('select id from exception_record where target=any($1)', [tasks])
          .catch(() => ({ rows: [] }))
      ).rows.map((r) => r.id)
      await run('delete from audit_event where target=any($1) OR target=any($2) OR actor=any($3)', [
        tasks,
        exs,
        made,
      ])
      await run('delete from exception_record where id=any($1)', [exs])
      await run('delete from approval where target=any($1)', [tasks])
      await run('delete from task where id=any($1)', [tasks])
      await run('delete from asset where id=any($1)', [assets])
      await run('delete from staff_role where role=any($1)', [ids])
      await run('delete from grant_rule where role=any($1)', [ids])
      await run('delete from role where id=any($1)', [ids])
      await run('delete from session_record where actor=any($1)', [made])
      await run('delete from staff where actor=any($1)', [made])
      await run('delete from principal where id=any($1)', [made])
      await run('delete from dedup where key=any($1)', [keys])
      await run('delete from department where id=any($1)', [[base, other]])
      await q.end().catch(() => {})
    }
  },
)
