require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes, createHash } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

const sha = (s) => createHash('sha256').update(s).digest('hex')

test(
  'files: grants, verified completion, quarantine, clean-only access',
  { timeout: 120000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'fl' + randomBytes(4).toString('hex'),
      base = randomUUID(),
      made = [],
      keys = [],
      roles = [],
      lookups = [],
      L = { requests: [], vehicles: [] }
    // A fake storage the test controls. Nothing real is contacted.
    const stored = new Map()
    const issued = []
    const storage = {
      async uploadGrant(i) {
        issued.push(i.key)
        return 'https://storage.invalid/put/' + i.key
      },
      async accessGrant(i) {
        return 'https://storage.invalid/get/' + i.key
      },
      async inspect(key) {
        return stored.get(key) ?? null
      },
    }
    let app, down
    const role = async (name, scope, ops) => {
      const id = randomUUID()
      roles.push(id)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        id,
        `${name}-${tag}`,
      ])
      for (const op of ops)
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
          [randomUUID(), id, op, scope],
        )
      return id
    }
    const account = async (name, o = {}) => {
      const { kind = 'staff', r = null } = o
      const p = randomUUID(),
        token = randomBytes(32).toString('base64url'),
        staff = randomUUID(),
        customer = randomUUID()
      made.push(p)
      await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
        p,
        kind,
        kind === 'customer' ? null : `${name}-${tag}`,
        kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
      ])
      if (kind === 'customer')
        await q.query(
          `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
          [customer, p],
        )
      else
        await q.query(
          `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
          [staff, p, 'E' + name + tag, base],
        )
      if (r)
        await q.query(
          `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
          [randomUUID(), staff, r],
        )
      await q.query(
        `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
        [randomUUID(), p, tokenHash(token)],
      )
      return { p, token, staff, customer }
    }
    const lookup = async (family) => {
      const id = randomUUID()
      lookups.push(id)
      await q.query(
        `insert into lookup(id,family,code,label_en,label_ar,active) values($1,$2,$3,'x','x',true)`,
        [id, family, 'c' + id.slice(0, 8)],
      )
      return id
    }
    try {
      await q.connect()
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [base, tag + 'a'],
      )
      const ops = [
        'post_files_start',
        'post_files_id_complete',
        'get_files_id_status',
        'get_files_id_access',
      ]
      const sa = await account('sa', { r: await role('sa', 'organization', ops) }),
        emp = await account('emp', { r: await role('emp', 'own', ops) }),
        other = await account('other', { r: await role('other', 'own', ops) }),
        nobody = await account('nobody'),
        custA = await account('ca', { kind: 'customer' }),
        custB = await account('cb', { kind: 'customer' })
      const make = await lookup('make'),
        model = await lookup('model')
      const vehicle = randomUUID()
      L.vehicles.push(vehicle)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
        [vehicle, make, model, tag],
      )
      const request = async (owner) => {
        const id = randomUUID()
        L.requests.push(id)
        await q.query(
          `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','undecided','fees')`,
          [id, 'R' + randomUUID().slice(0, 12), owner, vehicle],
        )
        return id
      }
      const reqA = await request(custA.customer)
      const caps = { 'cap-a': reqA }
      app = await createApp({
        storage: {
          uploadGrant: (i) => (down ? Promise.reject(new Error('boom')) : storage.uploadGrant(i)),
          accessGrant: storage.accessGrant,
          inspect: storage.inspect,
        },
        capabilities: {
          async resolve(t) {
            return caps[t] ? { request: caps[t] } : null
          },
        },
      })
      await app.listen(0, '127.0.0.1')
      const root = (await app.getUrl()) + '/api/v1/files'
      const call = (path, method, u, body, o = {}) => {
        if (o.key) keys.push(o.key)
        return fetch(root + path, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.cap ? { 'x-request-capability': o.cap } : {}),
            ...(o.key ? { 'idempotency-key': o.key } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      }
      const content = (n) => 'file-' + n + tag
      const decl = (n, o = {}) => ({
        media_type: 'image/jpeg',
        bytes: 100 + n,
        checksum: sha(content(n)),
        purpose: 'photo',
        ...o,
      })
      const start = (u, body, o = {}) => call('/start', 'POST', u, body, { key: randomUUID(), ...o })
      const complete = (u, id, checksum, o = {}) =>
        call(`/${id}/complete`, 'POST', u, { checksum }, { key: randomUUID(), ...o })
      const refuse = async (r, status, code) => {
        const b = await r.json()
        assert.deepEqual([r.status, b.code], [status, code], JSON.stringify(b))
      }
      const put = (id, n, o = {}) =>
        stored.set('uploads/' + id, {
          bytes: 100 + n,
          checksum: sha(content(n)),
          media_type: 'image/jpeg',
          ...o,
        })

      // Access.
      await refuse(await start(null, decl(1)), 401, 'UNAUTHENTICATED')
      await refuse(await start(null, decl(1), { cap: 'cap-none' }), 401, 'UNAUTHENTICATED')
      await refuse(await start(nobody, decl(1)), 403, 'ROLE_DENIED')
      assert.equal((await call(`/${randomUUID()}/status`, 'GET', nobody)).status, 403)
      assert.equal((await call(`/${randomUUID()}/access`, 'GET', nobody)).status, 403)
      assert.equal(
        (await call(`/${randomUUID()}/access`, 'GET', null, undefined, { cap: 'cap-a' })).status,
        401,
        'guests cannot download',
      )
      // Validation.
      for (const bad of [
        null,
        {},
        decl(1, { media_type: 'text/html' }),
        decl(1, { bytes: 0 }),
        decl(1, { bytes: 26 * 1024 * 1024 }),
        decl(1, { bytes: 1.5 }),
        decl(1, { checksum: 'abc' }),
        decl(1, { checksum: sha('x').toUpperCase() }),
        decl(1, { purpose: 'Bad One' }),
        decl(1, { previous: 'x' }),
        decl(1, { target: 'x' }),
        { ...decl(1), extra: 1 },
      ])
        assert.equal((await start(emp, bad)).status, 400, JSON.stringify(bad))
      assert.equal((await call('/start', 'POST', emp, decl(1))).status, 400, 'key required')
      assert.equal((await complete(emp, 'nope', sha('x'))).status, 400)
      assert.equal(
        (await call(`/${randomUUID()}/complete`, 'POST', emp, { checksum: 'x' }, { key: randomUUID() }))
          .status,
        400,
      )

      // Start: a pending file and a short-lived grant that is never stored.
      const k = randomUUID()
      const s1 = await start(emp, decl(1), { key: k })
      assert.equal(s1.status, 200)
      const g1 = await s1.json()
      assert.deepEqual(Object.keys(g1).sort(), ['asset_id', 'expires_at', 'upload_url'])
      assert.equal(g1.upload_url, 'https://storage.invalid/put/uploads/' + g1.asset_id)
      const ttl = new Date(g1.expires_at).getTime() - Date.now()
      assert.ok(ttl > 14 * 60_000 && ttl <= 15 * 60_000, 'fifteen minutes')
      assert.equal(s1.headers.get('cache-control'), 'no-store')
      const row = (
        await q.query('select owner,state,bytes::int,media_type,checksum from asset where id=$1', [
          g1.asset_id,
        ])
      ).rows[0]
      assert.deepEqual(
        [row.owner, row.state, row.bytes, row.media_type, row.checksum],
        [emp.p, 'pending', 101, 'image/jpeg', sha(content(1))],
      )
      const saved = (
        await q.query(`select result from dedup where scope='post_files_start' AND key=$1`, [k])
      ).rows[0].result
      assert.deepEqual(saved, { id: g1.asset_id }, 'no URL in replay history')
      // Replay: the same file, a fresh grant. A different body with the same key conflicts.
      const rep = await (await start(emp, decl(1), { key: k })).json()
      assert.equal(rep.asset_id, g1.asset_id)
      assert.equal((await start(emp, decl(2), { key: k })).status, 409)
      assert.equal(
        (await q.query('select count(*)::int c from asset where owner=$1', [emp.p])).rows[0].c,
        1,
      )
      // A storage failure is a 503 and leaves no half-made state behind the key's receipt.
      down = true
      await refuse(await start(emp, decl(7)), 503, 'STORAGE_UNAVAILABLE')
      down = false

      // Status: the uploader only.
      const st = await call(`/${g1.asset_id}/status`, 'GET', emp)
      assert.deepEqual(await st.json(), { id: g1.asset_id, state: 'pending' })
      for (const u of [other, sa, custA])
        assert.equal((await call(`/${g1.asset_id}/status`, 'GET', u)).status, 404)
      assert.equal((await call(`/${randomUUID()}/status`, 'GET', emp)).status, 404)

      // Complete: the checksum, then what storage really holds.
      await refuse(await complete(emp, g1.asset_id, sha('other')), 422, 'CHECKSUM_MISMATCH')
      await refuse(await complete(emp, g1.asset_id, sha(content(1))), 422, 'UPLOAD_MISSING')
      put(g1.asset_id, 1, { bytes: 5 })
      await refuse(await complete(emp, g1.asset_id, sha(content(1))), 422, 'UPLOAD_MISMATCH')
      put(g1.asset_id, 1, { checksum: sha('tampered') })
      await refuse(await complete(emp, g1.asset_id, sha(content(1))), 422, 'UPLOAD_MISMATCH')
      put(g1.asset_id, 1, { media_type: 'application/pdf' })
      await refuse(await complete(emp, g1.asset_id, sha(content(1))), 422, 'UPLOAD_MISMATCH')
      assert.equal(
        (await q.query('select state from asset where id=$1', [g1.asset_id])).rows[0].state,
        'pending',
        'refusals change nothing',
      )
      assert.equal((await complete(other, g1.asset_id, sha(content(1)))).status, 404, 'not theirs')
      put(g1.asset_id, 1)
      const ck = randomUUID()
      const c1 = await complete(emp, g1.asset_id, sha(content(1)), { key: ck })
      assert.equal(c1.status, 200)
      const rc = await c1.json()
      assert.deepEqual([rc.id, rc.version, rc.state], [g1.asset_id, 2, 'quarantined'])
      assert.deepEqual(
        await (await complete(emp, g1.asset_id, sha(content(1)), { key: ck })).json(),
        rc,
        'replay',
      )
      await refuse(await complete(emp, g1.asset_id, sha(content(1))), 409, 'INVALID_STATE')
      assert.equal(
        (await q.query('select count(*)::int c from audit_event where target=$1', [g1.asset_id])).rows[0]
          .c,
        2,
      )

      // Access: only a clean file, only where it is visible now.
      await refuse(await call(`/${g1.asset_id}/access`, 'GET', emp), 422, 'NOT_CLEAN')
      await q.query(`update asset set state='clean' where id=$1`, [g1.asset_id])
      const ac = await call(`/${g1.asset_id}/access`, 'GET', emp)
      assert.equal(ac.status, 200)
      const url = await ac.json()
      assert.equal(url.url, 'https://storage.invalid/get/uploads/' + g1.asset_id)
      assert.ok(new Date(url.expires_at).getTime() > Date.now())
      assert.equal(ac.headers.get('cache-control'), 'no-store')
      assert.equal((await call(`/${g1.asset_id}/access`, 'GET', sa)).status, 200, 'organization scope')
      assert.equal((await call(`/${g1.asset_id}/access`, 'GET', other)).status, 404)
      assert.equal((await call(`/${g1.asset_id}/access`, 'GET', custA)).status, 404)
      // An attachment widens access exactly as far as its visibility.
      await q.query(
        `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'request',$3,'photo','customer')`,
        [randomUUID(), g1.asset_id, reqA],
      )
      assert.equal(
        (await call(`/${g1.asset_id}/access`, 'GET', custA)).status,
        200,
        'the customer who owns the request',
      )
      assert.equal((await call(`/${g1.asset_id}/access`, 'GET', custB)).status, 404)
      await q.query(`update attachment set visibility='private' where asset=$1`, [g1.asset_id])
      assert.equal(
        (await call(`/${g1.asset_id}/access`, 'GET', custA)).status,
        404,
        'checked at every call',
      )
      await q.query(`update asset set state='archived' where id=$1`, [g1.asset_id])
      await refuse(await call(`/${g1.asset_id}/access`, 'GET', emp), 422, 'NOT_CLEAN')

      // Customers upload, and a new revision points at the earlier one.
      const cs = await (await start(custA, decl(3))).json()
      assert.equal((await call(`/${cs.asset_id}/status`, 'GET', custA)).status, 200)
      assert.equal((await call(`/${cs.asset_id}/status`, 'GET', custB)).status, 404)
      await refuse(await start(custA, decl(4, { previous: cs.asset_id })), 422, 'INVALID_PREVIOUS')
      put(cs.asset_id, 3)
      assert.equal((await complete(custA, cs.asset_id, sha(content(3)))).status, 200)
      const rev = await start(custA, decl(4, { previous: cs.asset_id }))
      assert.equal(rev.status, 200)
      assert.equal(
        (await q.query('select previous from asset where id=$1', [(await rev.json()).asset_id])).rows[0]
          .previous,
        cs.asset_id,
      )
      await refuse(await start(custB, decl(5, { previous: cs.asset_id })), 422, 'INVALID_PREVIOUS')
      await refuse(await start(custA, decl(5, { previous: randomUUID() })), 422, 'INVALID_PREVIOUS')

      // Guests: their own request, and only intake or deposit proof.
      await refuse(
        await start(null, decl(6, { purpose: 'photo' }), { cap: 'cap-a' }),
        403,
        'FILE_RESTRICTED',
      )
      await refuse(
        await start(null, decl(6, { purpose: 'intake', previous: cs.asset_id }), { cap: 'cap-a' }),
        403,
        'FILE_RESTRICTED',
      )
      await refuse(
        await start(null, decl(6, { purpose: 'intake', target: randomUUID() }), { cap: 'cap-a' }),
        404,
        'NOT_FOUND',
      )
      const gs = await start(null, decl(6, { purpose: 'deposit_proof', target: reqA }), { cap: 'cap-a' })
      assert.equal(gs.status, 200)
      const gid = (await gs.json()).asset_id
      assert.equal((await q.query('select owner from asset where id=$1', [gid])).rows[0].owner, null)
      assert.deepEqual(
        (
          await q.query(`select target_type,target,purpose,visibility from attachment where asset=$1`, [
            gid,
          ])
        ).rows,
        [{ target_type: 'request', target: reqA, purpose: 'deposit_proof', visibility: 'operations' }],
      )
      assert.equal((await call(`/${gid}/status`, 'GET', null, undefined, { cap: 'cap-a' })).status, 200)
      assert.equal(
        (await call(`/${gid}/status`, 'GET', null, undefined, { cap: 'cap-none' })).status,
        401,
      )
      assert.equal((await call(`/${gid}/status`, 'GET', emp)).status, 404, 'staff are not the uploader')
      await refuse(await complete(null, gid, sha(content(6)), { cap: 'cap-a' }), 422, 'UPLOAD_MISSING')
      put(gid, 6)
      assert.equal((await complete(null, gid, sha(content(6)), { cap: 'cap-a' })).status, 200)
      assert.equal(
        (await q.query('select state from asset where id=$1', [gid])).rows[0].state,
        'quarantined',
      )
      // Another guest's capability cannot see or finish it.
      caps['cap-b'] = await request(custB.customer)
      assert.equal((await call(`/${gid}/status`, 'GET', null, undefined, { cap: 'cap-b' })).status, 404)

      // Too many open uploads.
      for (let n = 0; n < 20; n++) {
        const r = await start(other, decl(100 + n))
        if (r.status !== 200) {
          assert.ok(n >= 19, 'cap reached too early')
          break
        }
      }
      await refuse(await start(other, decl(200)), 429, 'TOO_MANY_UPLOADS')
      // Without a storage provider the default fails closed.
      const {
        UnavailableStorage,
      } = require('../dist/modules/evidence/infrastructure/adapters/unavailable-storage.adapter')
      for (const f of ['uploadGrant', 'accessGrant', 'inspect'])
        await assert.rejects(
          new UnavailableStorage()[f](),
          (e) => e.kind === 'unavailable' && e.code === 'STORAGE_UNAVAILABLE',
        )
      // Grants are live.
      await q.query(
        `update grant_rule set active=false where operation='post_files_start' AND role=any($1)`,
        [roles],
      )
      assert.equal((await start(emp, decl(8))).status, 403)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const owned = (
        await q
          .query(
            'select id from asset where owner=any($1) OR id in (select asset from attachment where target=any($2))',
            [made, L.requests],
          )
          .catch(() => ({ rows: [] }))
      ).rows.map((r) => r.id)
      await run('delete from audit_event where target=any($1) OR actor=any($2)', [owned, made])
      await run('delete from attachment where asset=any($1)', [owned])
      await run('update asset set previous=null where id=any($1)', [owned])
      await run('delete from asset where id=any($1)', [owned])
      await run('delete from dedup where key=any($1)', [keys])
      await run(
        `delete from dedup where scope in ('post_files_start','post_files_id_complete') AND created_at>now()-interval '1 hour' AND result::text like any($1)`,
        [owned.map((i) => `%${i}%`)],
      )
      await run('delete from request where id=any($1)', [L.requests])
      await run('delete from vehicle where id=any($1)', [L.vehicles])
      await run('delete from lookup where id=any($1)', [lookups])
      await run('delete from staff_role where role=any($1)', [roles])
      await run('delete from grant_rule where role=any($1)', [roles])
      await run('delete from role where id=any($1)', [roles])
      await run('delete from session_record where actor=any($1)', [made])
      await run('delete from customer where actor=any($1)', [made])
      await run('delete from staff where actor=any($1)', [made])
      await run('delete from principal where id=any($1)', [made])
      await run('delete from department where id=$1', [base])
      await q.end().catch(() => {})
    }
  },
)
