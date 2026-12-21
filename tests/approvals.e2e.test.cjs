require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'approvals: immutable votes on one revision, capacity decided by the server',
  { timeout: 90000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'ap' + randomBytes(4).toString('hex'),
      base = randomUUID(),
      other = randomUUID(),
      roles = {},
      made = [],
      keys = [],
      tasks = [],
      leaves = []
    let app
    const role = async (name, ...ops) => {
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
      const { kind = 'staff', dept = base, manager = null } = o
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
          `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active,manager)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true,$5)`,
          [staff, p, 'E' + name + tag, dept, manager],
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
        finance: await role('finance'),
        qc: await role('qc'),
        plain: await role('clerk'),
        readOnly: await role('viewer'),
      }
      // Everyone who may vote holds the voting grant. Reading is a manager and Super Admin matter.
      for (const r of [R.manager, R.sa, R.finance, R.qc, R.plain])
        await grant(r, 'post_approvals', 'department')
      await grant(R.manager, 'get_approvals', 'department')
      await grant(R.manager, 'get_approvals_id', 'department')
      await grant(R.sa, 'get_approvals', 'organization')
      await grant(R.sa, 'get_approvals_id', 'organization')
      await grant(R.readOnly, 'get_approvals', 'own')
      await grant(R.readOnly, 'get_approvals_id', 'own')
      const sa = await account('sa'),
        mgr = await account('mgr'),
        fin = await account('fin'),
        qcr = await account('qcr'),
        clerk = await account('clerk'),
        both = await account('both'),
        rival = await account('rival', { dept: other }),
        acting = await account('acting'),
        nobody = await account('nobody'),
        viewer = await account('viewer'),
        cust = await account('c', { kind: 'customer' })
      await give(sa, R.sa)
      await give(mgr, R.manager)
      await give(fin, R.finance)
      await give(qcr, R.qc)
      await give(clerk, R.plain)
      await give(both, R.finance)
      await give(both, R.qc)
      await give(rival, R.manager)
      await give(acting, R.plain)
      await give(viewer, R.readOnly)
      await give(nobody, R.readOnly)
      await q.query(`delete from staff_role where staff=$1`, [nobody.staff])

      // A record to vote on. Tasks carry a version.
      const task = async (o = {}) => {
        const id = randomUUID()
        tasks.push(id)
        await q.query(
          `insert into task(id,department,role,kind,target_type,target,owner,claimed,state) values($1,$2,$3,'k','t',$4,$5,$6,$7)`,
          [
            id,
            base,
            R.plain,
            randomUUID(),
            o.owner ?? null,
            o.owner ? new Date() : null,
            o.owner ? 'claimed' : 'queued',
          ],
        )
        return id
      }
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/approvals'
      const call = (path, method, u, body, key) => {
        if (key) keys.push(key)
        return fetch(url + path, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(key ? { 'idempotency-key': key } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      }
      const vote = (u, body, key = randomUUID()) => call('', 'POST', u, body, key)
      const T1 = await task()
      const v = (o = {}) => ({
        target_type: 'task',
        target: T1,
        revision: 1,
        action: 'cancel',
        decision: 'approve',
        ...o,
      })
      const refuse = async (r, status, code) => {
        const b = await r.json()
        assert.deepEqual([r.status, b.code], [status, code], JSON.stringify(b))
      }

      // Access.
      assert.equal((await vote(null, v())).status, 401)
      assert.equal((await vote(nobody, v())).status, 403, 'no voting grant')
      assert.equal((await vote(cust, v())).status, 403)
      assert.equal((await call('', 'GET')).status, 401)
      for (const u of [nobody, cust]) assert.equal((await call('', 'GET', u)).status, 403)

      // Validation.
      for (const bad of [
        null,
        {},
        v({ extra: 1 }),
        v({ target_type: 'planet' }),
        v({ target: 'x' }),
        v({ revision: -1 }),
        v({ revision: 1.5 }),
        v({ action: 'Cancel It' }),
        v({ action: '' }),
        v({ decision: 'abstain' }),
        v({ decision: 'reject' }),
        v({ reason: '' }),
        v({ decision: 'reject', reason: ' ' }),
      ])
        assert.equal((await vote(mgr, bad)).status, 400, JSON.stringify(bad))
      assert.equal((await call('', 'POST', mgr, v())).status, 400, 'key required')

      // Capacity is the server's call. Two capacities for one person is refused.
      await refuse(await vote(both, v()), 403, 'AMBIGUOUS_CAPACITY')
      await refuse(await vote(viewer, v()), 403, 'ROLE_DENIED')
      await refuse(await vote(clerk, v()), 403, 'NO_CAPACITY')
      await refuse(await vote(mgr, v({ target: randomUUID() })), 422, 'UNKNOWN_TARGET')
      await refuse(await vote(mgr, v({ revision: 7 })), 409, 'STALE_REVISION')
      assert.equal(
        (await q.query('select count(*)::int c from approval where target=any($1)', [tasks])).rows[0].c,
        0,
      )
      // Sensitive actions are for the manager and Super Admin only.
      for (const a of ['refund', 'financial_adjustment', 'reopen', 'signature_override']) {
        await refuse(await vote(fin, v({ action: a })), 403, 'CAPACITY_NOT_ALLOWED')
        await refuse(await vote(qcr, v({ action: a })), 403, 'CAPACITY_NOT_ALLOWED')
      }
      // Work you hold is not yours to approve.
      const held = await task({ owner: mgr.staff })
      await refuse(await vote(mgr, v({ target: held })), 422, 'OWN_WORK')

      // Votes. Capacity and department are recorded as resolved.
      const k = randomUUID()
      const r1 = await vote(mgr, v(), k)
      assert.equal(r1.status, 200)
      const rec = await r1.json()
      assert.deepEqual([rec.version, rec.state], [1, 'approved'])
      assert.deepEqual(await (await vote(mgr, v(), k)).json(), rec, 'replay')
      const row = (await q.query('select * from approval where id=$1', [rec.id])).rows[0]
      assert.deepEqual(
        [row.capacity, row.voter, row.department, row.decision, row.revision, row.action],
        ['manager', mgr.staff, base, 'approve', 1, 'cancel'],
      )
      assert.equal(
        (await vote(mgr, v({ decision: 'reject', reason: 'changed my mind' }), k)).status,
        409,
        'same key, other content',
      )
      await refuse(await vote(mgr, v()), 409, 'ALREADY_VOTED')
      await refuse(await vote(mgr, v({ decision: 'reject', reason: 'no' })), 409, 'ALREADY_VOTED')
      assert.equal(
        (await vote(mgr, v({ action: 'reassign' }))).status,
        200,
        'another action is another vote',
      )
      const rj = await vote(sa, v({ action: 'refund', decision: 'reject', reason: 'out of policy' }))
      assert.equal(rj.status, 200)
      assert.deepEqual([(await rj.json()).state], ['rejected'])
      assert.equal((await vote(sa, v({ action: 'refund' }))).status, 409, 'a rejection is final too')
      assert.equal((await vote(fin, v())).status, 200)
      assert.equal((await vote(qcr, v())).status, 200)
      // Two votes at once from one voter: one lands.
      const T2 = await task()
      const twice = await Promise.all([vote(fin, v({ target: T2 })), vote(fin, v({ target: T2 }))])
      assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409])
      // An acting manager votes in that capacity, for the department they cover.
      await q.query(
        `insert into delegation(id,department,manager,delegate,starts,ends,reason) values($1,$2,$3,$4,now()-interval '1 hour',now()+interval '1 day','cover')`,
        [randomUUID(), other, mgr.staff, acting.staff],
      )
      const ar = await vote(acting, v({ target: T2 }))
      assert.equal(ar.status, 200, await ar.clone().text())
      const arow = (
        await q.query('select capacity,department from approval where id=$1', [(await ar.json()).id])
      ).rows[0]
      assert.deepEqual([arow.capacity, arow.department], ['acting', other])
      await q.query(`delete from delegation where delegate=$1`, [acting.staff])
      await refuse(await vote(acting, v({ target: T2, action: 'reassign' })), 403, 'NO_CAPACITY')
      // A changed record invalidates the revision. The same vote on the new revision is a new vote.
      await q.query(`update task set version=2,updated_at=now() where id=$1`, [T1])
      await refuse(await vote(sa, v()), 409, 'STALE_REVISION')
      assert.equal((await vote(sa, v({ revision: 2 }))).status, 200)
      assert.equal((await vote(mgr, v({ revision: 2 }))).status, 200, 'revision 2 starts clean')

      // Reading. A manager sees their department, the Super Admin everything, a plain reader only their own votes.
      const mine = async (u, qs = '') => {
        const r = await call('?limit=100' + qs, 'GET', u)
        assert.equal(r.status, 200, await r.clone().text())
        return (await r.json()).items.filter((x) => tasks.includes(x.target))
      }
      const all = await mine(sa)
      assert.ok(all.length >= 9)
      assert.ok((await mine(mgr)).every((x) => x.department === base))
      const rv = await mine(rival)
      assert.deepEqual(
        rv.map((x) => x.capacity),
        ['acting'],
        'the other department sees only the vote cast for it',
      )
      await q.query(`update staff_role set ends=NULL where staff=$1`, [viewer.staff])
      assert.deepEqual(await mine(viewer), [], 'own scope sees only their own votes')
      assert.ok((await mine(sa, '&voter=' + mgr.staff)).every((x) => x.voter === mgr.staff))
      assert.equal((await mine(sa, '&voter=' + mgr.staff)).length, 3)
      assert.deepEqual(await mine(mgr, '&department=' + other), [], 'filters never widen')
      for (const bad of ['?voter=x', '?department=1', '?limit=0', '?cursor=zz'])
        assert.equal((await call(bad, 'GET', sa)).status, 400, bad)
      const one = await call('/' + rec.id, 'GET', sa)
      assert.equal(one.status, 200)
      assert.equal(one.headers.get('etag'), '"1"')
      const ob = await one.json()
      assert.deepEqual(
        [ob.capacity, ob.decision, ob.voter, ob.target_type, ob.revision],
        ['manager', 'approve', mgr.staff, 'task', 1],
      )
      assert.match(ob.voted_at, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/)
      assert.equal('reason' in ob, false, 'no reason given, none shown')
      assert.equal((await call('/' + rec.id, 'GET', rival)).status, 404)
      assert.equal((await call('/' + randomUUID(), 'GET', sa)).status, 404)
      assert.equal((await call('/nope', 'GET', sa)).status, 400)
      const reasoned = (await mine(sa, '&voter=' + sa.staff))[0]
      assert.equal(reasoned.reason, 'out of policy')
      // Paging.
      const seen = []
      let cursor
      for (let i = 0; i < 40; i++) {
        const pg = await (
          await call('?limit=2' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''), 'GET', sa)
        ).json()
        seen.push(...pg.items.map((x) => x.id))
        cursor = pg.next_cursor
        if (!cursor) break
      }
      assert.ok(all.every((x) => seen.includes(x.id)))
      const first = await (await call('?limit=1', 'GET', sa)).json()
      assert.equal(
        (
          await call(
            '?voter=' + mgr.staff + '&cursor=' + encodeURIComponent(first.next_cursor),
            'GET',
            sa,
          )
        ).status,
        400,
      )
      // Immutable: the table keeps what was voted. Audit holds the trail.
      assert.ok(
        (
          await q.query(
            `select count(*)::int c from audit_event where action='approval_vote' AND target=any($1)`,
            [tasks],
          )
        ).rows[0].c >= 9,
      )
      // Grants are live.
      await q.query(`update grant_rule set active=false where operation='post_approvals' AND role=$1`, [
        R.qc,
      ])
      assert.equal((await vote(qcr, v({ target: T2 }))).status, 403)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const ids = Object.values(roles)
      await run('delete from approval where target=any($1)', [tasks])
      await run('delete from audit_event where target=any($1) OR actor=any($2)', [tasks, made])
      await run('delete from task where id=any($1)', [tasks])
      await run('delete from delegation where department=any($1)', [[base, other]])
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
