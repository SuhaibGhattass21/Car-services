require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'trainings: HR manages, employees complete, someone else verifies',
  { timeout: 90000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'tr' + randomUUID().slice(0, 8),
      base = randomUUID(),
      other = randomUUID(),
      roles = { org: randomUUID(), dept: randomUUID(), own: randomUUID(), rep: randomUUID() },
      made = [],
      keys = [],
      staffIds = [],
      assets = []
    let app,
      n = 0
    const account = async (name, o = {}) => {
      const { kind = 'staff', dept = base, manager = null, active = true } = o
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
      if (kind !== 'customer') {
        staffIds.push(staff)
        await q.query(
          `insert into staff(id,actor,employee_no,full_name,phone,department,manager,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,$5,'t','employee','2020-01-01',$6)`,
          [staff, p, 'E' + name + tag, dept, manager, active],
        )
      }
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
    const asset = async (owner, state = 'clean') => {
      const id = randomUUID()
      assets.push(id)
      await q.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'application/pdf',10,'abc',$4)`,
        [id, owner, `${tag}/${id}`, state],
      )
      return id
    }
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
      for (const id of Object.values(roles))
        await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
          id,
          `r${n++}-${tag}`,
        ])
      const grant = (role, op, scope) =>
        q.query(`insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`, [
          randomUUID(),
          role,
          op,
          scope,
        ])
      for (const op of ['get_trainings', 'get_trainings_id']) {
        await grant(roles.org, op, 'organization')
        await grant(roles.dept, op, 'department')
        await grant(roles.own, op, 'own')
        await grant(roles.rep, op, 'related')
      }
      for (const op of ['post_trainings', 'post_trainings_id_verify']) {
        await grant(roles.org, op, 'organization')
        await grant(roles.dept, op, 'department')
        await grant(roles.own, op, 'own') // an own-scope grant still cannot manage records
      }
      await grant(roles.own, 'post_trainings_id_complete', 'own')

      const worker = await account('worker'),
        mate = await account('mate'),
        away = await account('away', { dept: other }),
        gone = await account('gone', { active: false }),
        hr = await account('hr'),
        narrow = await account('narrow'),
        nobody = await account('nobody'),
        cust = await account('c', { kind: 'customer' })
      await give(worker, roles.own)
      await give(mate, roles.own)
      await give(hr, roles.org)
      await give(hr, roles.own) // HR is also an employee with their own training
      await give(narrow, roles.dept)
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/trainings'
      const call = (path, method, u, body, k, version) => {
        if (k) keys.push(k)
        return fetch(url + path, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(k ? { 'idempotency-key': k } : {}),
            ...(version === undefined ? {} : { 'if-match': `"${version}"` }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      }
      const day = 86400000,
        at = (d) => new Date(Date.now() + d * day).toISOString()
      const mk = (extra = {}) => ({
        staff: worker.staff,
        category: 'training',
        skill: '  welding ',
        ...extra,
      })
      const post = (b, u = hr, k = randomUUID()) => call('', 'POST', u, b, k)
      const complete = (id, u, v = 1, b = { completed: at(-1) }, k = randomUUID()) =>
        call(`/${id}/complete`, 'POST', u, b, k, v)
      const verify = (id, u, v = 2, k = randomUUID()) => call(`/${id}/verify`, 'POST', u, {}, k, v)

      // Sessions and grants.
      const probes = [
        ['', 'GET'],
        ['/' + base, 'GET'],
        ['', 'POST', mk()],
        [`/${base}/complete`, 'POST', { completed: at(-1) }],
        [`/${base}/verify`, 'POST', {}],
      ]
      for (const [path, method, body] of probes)
        assert.equal(
          (await call(path, method, null, body, method === 'POST' ? randomUUID() : undefined, 1)).status,
          401,
        )
      for (const u of [nobody, cust])
        for (const [path, method, body] of probes)
          assert.equal(
            (await call(path, method, u, body, method === 'POST' ? randomUUID() : undefined, 1)).status,
            403,
          )
      assert.equal((await post(mk(), worker)).status, 403, 'own scope cannot create')
      assert.equal((await verify(base, worker)).status, 403, 'own scope cannot verify')

      // Input is strict.
      for (const bad of [
        {},
        mk({ extra: 1 }),
        mk({ staff: 'x' }),
        mk({ category: 'hobby' }),
        mk({ skill: ' ' }),
        mk({ trainer: '' }),
        mk({ proof: 'x' }),
        mk({ completed: 'yesterday' }),
        mk({ completed: at(-5), expires: at(-6) }),
      ])
        assert.equal((await post(bad)).status, 400)
      assert.equal((await call('', 'POST', hr, mk())).status, 400, 'key required')
      assert.equal((await call('/nope', 'GET', hr)).status, 400)
      for (const qs of [
        '?limit=0',
        '?x=1',
        '?state=gone',
        '?staff=zz',
        '?proof=1',
        '?verifier=1',
        '?cursor=zz',
      ])
        assert.equal((await call(qs, 'GET', hr)).status, 400, qs)

      // Refusals leave nothing behind and keep the key usable.
      const pending = await asset(worker.p, 'pending')
      const kr = randomUUID()
      for (const [bad, who] of [
        [mk({ staff: randomUUID() }), hr],
        [mk({ staff: gone.staff }), hr],
        [mk({ staff: away.staff }), narrow],
        [mk({ completed: at(5) }), hr],
        [mk({ proof: randomUUID() }), hr],
        [mk({ proof: pending }), hr],
      ])
        assert.equal((await post(bad, who, kr)).status, 422, JSON.stringify(bad))
      assert.equal((await q.query('select 1 from dedup where key=$1', [kr])).rowCount, 0)
      assert.equal(
        (
          await q.query('select 1 from training where staff=any($1)', [
            [worker.staff, away.staff, gone.staff],
          ])
        ).rowCount,
        0,
      )

      // Create. Without a completion it is assigned, with one it awaits verification.
      const clean = await asset(worker.p),
        theirs = await asset(mate.p)
      const body = mk({ trainer: 'Sam', expires: at(200) })
      let r = await post(body, hr, kr)
      assert.equal(r.status, 200)
      const rc = await r.json()
      assert.deepEqual(Object.keys(rc).sort(), ['correlation', 'id', 'state', 'version'])
      assert.deepEqual([rc.version, rc.state], [1, 'assigned'])
      assert.equal(r.headers.get('etag'), '"1"')
      assert.deepEqual(await (await post(body, hr, kr)).json(), rc, 'replay')
      assert.equal((await post(mk({ skill: 'other' }), hr, kr)).status, 409, 'same key, other content')
      assert.equal(
        (
          await q.query(
            `select 1 from audit_event where actor=$1 AND action='training_create' AND target=$2`,
            [hr.p, rc.id],
          )
        ).rowCount,
        1,
      )
      const done = await (
        await post(mk({ skill: 'safety', category: 'certificate', completed: at(-2), proof: clean }))
      ).json()
      assert.equal(done.state, 'completed')
      const bare = await (await post(mk({ skill: 'no proof', completed: at(-2) }))).json()
      const lapsed = await (
        await post(
          mk({
            skill: 'lapsed',
            category: 'certificate',
            completed: at(-400),
            expires: at(-1),
            proof: clean,
          }),
        )
      ).json()
      const hrs = await (await post(mk({ staff: hr.staff, skill: 'hr own' }))).json()
      const awayRec = await (await post(mk({ staff: away.staff, skill: 'far' }))).json()

      // Read back, scope and filters.
      r = await call('/' + rc.id, 'GET', hr)
      assert.equal(r.status, 200)
      assert.equal(r.headers.get('etag'), '"1"')
      const rec = await r.json()
      assert.deepEqual(Object.keys(rec).sort(), [
        'category',
        'created_at',
        'expires',
        'id',
        'skill',
        'staff',
        'state',
        'trainer',
        'updated_at',
        'version',
      ])
      assert.deepEqual([rec.skill, rec.trainer, rec.state], ['welding', 'Sam', 'assigned'])
      for (const [who, status] of [
        [worker, 200],
        [narrow, 200],
        [mate, 404],
        [nobody, 403],
      ])
        assert.equal((await call('/' + rc.id, 'GET', who)).status, status)
      assert.equal((await call('/' + awayRec.id, 'GET', narrow)).status, 404)
      assert.equal((await call('/' + randomUUID(), 'GET', hr)).status, 404)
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
      const all = [rc.id, done.id, bare.id, lapsed.id, hrs.id, awayRec.id]
      const asHr = await ids(hr)
      for (const id of all) assert.ok(asHr.includes(id))
      assert.deepEqual((await ids(worker)).sort(), [rc.id, done.id, bare.id, lapsed.id].sort())
      assert.ok(!(await ids(narrow)).includes(awayRec.id))
      assert.deepEqual(await ids(hr, '&staff=' + away.staff), [awayRec.id])
      assert.deepEqual(await ids(worker, '&staff=' + away.staff), [], 'filters never widen scope')
      assert.deepEqual((await ids(hr, '&proof=' + clean)).sort(), [done.id, lapsed.id].sort())
      assert.ok((await ids(hr, '&state=completed')).includes(done.id))
      assert.ok(!(await ids(hr, '&state=assigned')).includes(done.id))
      const c1 = (await (await call('?limit=1', 'GET', hr)).json()).next_cursor
      assert.equal((await call('?limit=1&state=assigned&cursor=' + c1, 'GET', hr)).status, 400)

      // Complete: only the person, only assigned, no future time, own scanned proof only.
      assert.equal((await complete(rc.id, mate)).status, 404, 'not yours')
      assert.equal((await complete(rc.id, hr)).status, 404, 'HR is not the assignee')
      assert.equal((await complete(randomUUID(), worker)).status, 404)
      assert.equal((await complete(rc.id, worker, 9)).status, 412)
      assert.equal((await complete(rc.id, worker, 1, { completed: at(3) })).status, 422, 'future')
      assert.equal(
        (await complete(rc.id, worker, 1, { completed: at(300) })).status,
        422,
        'after expiry',
      )
      assert.equal((await complete(rc.id, worker, 1, {})).status, 400)
      assert.equal(
        (await complete(rc.id, worker, 1, { completed: at(-1), proof: theirs })).status,
        422,
        "someone else's file",
      )
      assert.equal(
        (await complete(rc.id, worker, 1, { completed: at(-1), proof: pending })).status,
        422,
        'not scanned',
      )
      assert.equal((await complete(done.id, worker, 1)).status, 409, 'already completed')
      const kc = randomUUID(),
        cbody = { completed: at(-1), proof: clean }
      r = await complete(rc.id, worker, 1, cbody, kc)
      assert.equal(r.status, 200)
      const crc = await r.json()
      assert.deepEqual([crc.version, crc.state], [2, 'completed'])
      assert.deepEqual(await (await complete(rc.id, worker, 1, cbody, kc)).json(), crc)
      assert.equal((await complete(rc.id, worker, 2)).status, 409)
      const after = (await q.query('select state,proof from training where id=$1', [rc.id])).rows[0]
      assert.deepEqual(after, { state: 'completed', proof: clean })
      assert.equal(
        (
          await q.query(
            `select 1 from audit_event where actor=$1 AND action='training_complete' AND target=$2`,
            [worker.p, rc.id],
          )
        ).rowCount,
        1,
      )

      // Verify: someone else, completed only, needs proof, not expired.
      assert.equal((await verify(rc.id, mate)).status, 403, 'own scope cannot verify')
      assert.equal((await verify(awayRec.id, narrow)).status, 404, 'outside reach')
      assert.equal((await verify(randomUUID(), hr)).status, 404)
      assert.equal((await verify(rc.id, hr, 9)).status, 412)
      assert.equal((await verify(bare.id, hr, 1)).status, 422, 'no proof')
      assert.equal((await verify(lapsed.id, hr, 1)).status, 422, 'already expired')
      assert.equal((await verify(awayRec.id, hr, 1)).status, 409, 'not completed yet')
      await complete(hrs.id, hr, 1) // HR records their own completion
      assert.equal((await verify(hrs.id, hr, 2)).status, 422, 'no self verification')
      assert.equal(
        (await call('/' + rc.id + '/verify', 'POST', hr, {}, randomUUID())).status,
        400,
        'If-Match',
      )
      const kv = randomUUID()
      r = await verify(rc.id, hr, 2, kv)
      assert.equal(r.status, 200)
      const vrc = await r.json()
      assert.deepEqual([vrc.version, vrc.state], [3, 'verified'])
      assert.deepEqual(await (await verify(rc.id, hr, 2, kv)).json(), vrc)
      assert.equal((await verify(rc.id, hr, 3)).status, 409, 'already verified')
      assert.equal(
        (await q.query('select verifier from training where id=$1', [rc.id])).rows[0].verifier,
        hr.staff,
      )
      assert.deepEqual(await ids(hr, '&verifier=' + hr.staff), [rc.id])
      assert.equal(
        (
          await q.query(
            `select 1 from audit_event where actor=$1 AND action='training_verify' AND target=$2`,
            [hr.p, rc.id],
          )
        ).rowCount,
        1,
      )

      // A verified record past its expiry reads as expired, and the state filter agrees.
      await q.query(
        `update training set expires=now()-interval '1 minute',completed=now()-interval '2 days' where id=$1`,
        [rc.id],
      )
      assert.equal((await call('/' + rc.id, 'GET', hr).then((x) => x.json())).state, 'expired')
      assert.ok((await ids(hr, '&state=expired')).includes(rc.id))
      assert.ok(!(await ids(hr, '&state=verified')).includes(rc.id))

      // Grants are live.
      await q.query(`update grant_rule set active=false where role=$1 AND operation='post_trainings'`, [
        roles.org,
      ])
      assert.equal((await post(mk({ skill: 'late' }))).status, 403)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from audit_event where actor=any($1)', [made])
      await run('delete from training where staff=any($1)', [staffIds])
      await run('delete from asset where id=any($1)', [assets])
      await run('delete from staff_role where role=any($1)', [Object.values(roles)])
      await run('delete from grant_rule where role=any($1)', [Object.values(roles)])
      await run('delete from role where id=any($1)', [Object.values(roles)])
      await run('delete from session_record where actor=any($1)', [made])
      await run('delete from staff where actor=any($1)', [made])
      await run('delete from principal where id=any($1)', [made])
      await run('delete from dedup where key=any($1)', [keys])
      await run('delete from department where id=any($1)', [[base, other]])
      await q.end().catch(() => {})
    }
  },
)
