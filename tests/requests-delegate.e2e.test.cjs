require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { Connections } = require('../dist/platform/connections')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')
const {
  CustomerVerificationRepository,
} = require('../dist/modules/identity/infrastructure/persistence/customer-verification.repository')

test(
  'requests delegate: an owner binds one representative to a request',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'rd' + randomBytes(4).toString('hex'),
      dept = randomUUID(),
      made = [],
      keys = [],
      L = { lookups: [], vehicles: [], owns: [], requests: [], jobs: [], challenges: [] }
    let app
    const phone = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
    const account = async (kind = 'customer') => {
      const p = randomUUID(),
        token = randomBytes(32).toString('base64url'),
        customer = randomUUID(),
        ph = phone()
      made.push(p)
      await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
        p,
        kind,
        kind === 'customer' ? null : 'st-' + tag,
        kind === 'customer' ? ph : null,
      ])
      if (kind === 'customer')
        await q.query(
          `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
          [customer, p],
        )
      else {
        await q.query(
          `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
          [dept, tag],
        )
        await q.query(
          `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
          [randomUUID(), p, 'E' + tag, dept],
        )
      }
      await q.query(
        `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
        [randomUUID(), p, tokenHash(token)],
      )
      return { p, token, customer, phone: ph }
    }
    const lookup = async (family, parent = null) => {
      const id = randomUUID()
      L.lookups.push(id)
      await q.query(
        `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,'x','x',true)`,
        [id, family, 'c' + id.slice(0, 8), parent],
      )
      return id
    }
    try {
      await q.connect()
      const a = await account(),
        b = await account(),
        d = await account(),
        staff = await account('staff')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1'
      const call = (id, u, body, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url}/requests/${id}/delegate`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
            ...(o.match === null ? {} : { 'if-match': `"${o.match ?? 1}"` }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      }
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const make = await lookup('make'),
        model = await lookup('model', make)
      const vehicle = async (c, n) => {
        const id = randomUUID()
        L.vehicles.push(id)
        await q.query(
          `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4||$5)`,
          [id, make, model, n, tag],
        )
        const ow = randomUUID()
        L.owns.push(ow)
        await q.query(
          `insert into ownership(id,customer,vehicle,starts,declaration) values($1,$2,$3,now()-interval '2 day',now())`,
          [ow, c.customer, id],
        )
        return id
      }
      const v1 = await vehicle(a, 1),
        vb = await vehicle(b, 2)
      const request = async (c, v, state = 'confirmed', jobState = null) => {
        const id = randomUUID()
        L.requests.push(id)
        await q.query(
          `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','undecided',$5)`,
          [id, 'R' + id.slice(0, 12), c.customer, v, state],
        )
        if (jobState) {
          const j = randomUUID()
          L.jobs.push(j)
          await q.query(
            `insert into job(id,ref,request,vehicle,owner,coordinator,state,closed_at) values($1,$2,$3,$4,$5,(select id from staff where actor=$6),$7,$8)`,
            [
              j,
              'J' + j.slice(0, 12),
              id,
              v,
              c.customer,
              staff.p,
              jobState,
              jobState === 'closed' ? new Date() : null,
            ],
          )
        }
        return id
      }
      const r1 = await request(a, v1),
        rDone = await request(a, v1, 'cancelled'),
        rClosed = await request(a, v1, 'confirmed', 'closed'),
        rOther = await request(b, vb),
        r2 = await request(a, v1),
        r3 = await request(a, v1),
        r4 = await request(a, v1, 'confirmed', 'active')
      const body = (o = {}) => ({
        name: 'Dana',
        phone: d.phone,
        can_request: true,
        pickup: true,
        collection: false,
        ...o,
      })
      const reps = (req) =>
        q.query('select * from representative where request=$1', [req]).then((r) => r.rows)

      // Access and shape.
      assert.equal((await call(r1, null, body())).status, 401)
      assert.equal((await call(r1, staff, body())).status, 403)
      assert.equal((await call(r1, a, body(), { nokey: true })).status, 400)
      assert.equal((await call(r1, a, body(), { match: null })).status, 400)
      assert.equal((await call('nope', a, body())).status, 400)
      for (const x of [
        undefined,
        null,
        {},
        { ...body(), extra: 1 },
        { ...body(), name: ' ' },
        { ...body(), phone: '0100' },
        { ...body(), can_request: 'yes' },
        { name: 'D', phone: d.phone, can_request: true, pickup: true },
      ])
        assert.equal((await call(r1, a, x)).status, 400, JSON.stringify(x))
      await refuse(await call(rOther, a, body()), 404, 'NOT_FOUND')
      await refuse(await call(randomUUID(), a, body()), 404, 'NOT_FOUND')
      await refuse(await call(r1, a, body(), { match: 9 }), 412, 'STALE_VERSION')
      await refuse(await call(r1, a, body({ phone: a.phone })), 422, 'OWN_PHONE')
      await refuse(await call(rDone, a, body()), 409, 'REQUEST_CLOSED')
      await refuse(await call(rClosed, a, body()), 409, 'REQUEST_CLOSED')
      for (const r of [r1, rDone, rClosed, rOther]) assert.equal((await reps(r)).length, 0)

      // Delegating to someone who already has an account.
      const key = randomUUID()
      const ok = await call(r1, a, body(), { key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const rec = await ok.json()
      assert.deepEqual([rec.version, rec.state, rec.related], [1, 'delegated', [r1]])
      assert.equal(ok.headers.get('etag'), '"1"')
      const [row] = await reps(r1)
      assert.deepEqual(
        [
          row.id,
          row.owner,
          row.name,
          row.phone,
          row.delegate,
          row.can_request,
          row.pickup,
          row.collection,
          row.revoked_at,
        ],
        [rec.id, a.customer, 'Dana', d.phone, d.p, true, true, false, null],
      )
      assert.deepEqual(
        await (await call(r1, a, body(), { key })).json(),
        rec,
        'a replay returns the first receipt',
      )
      await refuse(await call(r1, a, body({ name: 'Other' }), { key }), 409, 'IDEMPOTENCY_CONFLICT')
      assert.equal((await reps(r1)).length, 1)
      // One representative per request. A refusal spends no key, and revoking frees the slot.
      await refuse(await call(r1, a, body({ phone: phone() })), 409, 'REPRESENTATIVE_EXISTS')
      const seen = await fetch(url + '/me/representations', {
        headers: { authorization: 'Bearer ' + d.token },
      })
      assert.deepEqual(
        (await seen.json()).items.map((i) => i.id),
        [rec.id],
      )
      await q.query('update representative set revoked_at=now() where id=$1', [rec.id])
      assert.equal((await call(r1, a, body({ phone: phone() }))).status, 200)
      assert.equal((await reps(r1)).length, 2)
      // A job in progress still takes a representative.
      assert.equal((await call(r4, a, body())).status, 200)

      // A prepared authorization caps what is granted, and is used up.
      const prepared = randomUUID(),
        pp = phone()
      await q.query(
        `insert into delegation_intent(id,owner,vehicle,name,phone,pickup,collection) values($1,$2,$3,'P',$4,true,false)`,
        [prepared, a.customer, v1, pp],
      )
      await refuse(
        await call(r2, a, body({ phone: pp, collection: true })),
        422,
        'EXCEEDS_AUTHORIZATION',
      )
      assert.equal((await reps(r2)).length, 0)
      assert.equal((await call(r2, a, body({ phone: pp, can_request: false }))).status, 200)
      const used = (
        await q.query('select request,version from delegation_intent where id=$1', [prepared])
      ).rows[0]
      assert.deepEqual([used.request, used.version], [r2, 2])

      // A representative with no account yet is bound once they register on that verified number.
      const stranger = phone()
      const s1 = await call(r3, a, body({ phone: stranger }))
      assert.equal(s1.status, 200)
      const sid = (await s1.json()).id
      assert.equal((await reps(r3))[0].delegate, null)
      const ch = randomUUID(),
        vkey = randomUUID()
      L.challenges.push(ch)
      keys.push(vkey)
      await q.query(
        `insert into challenge(id,phone,purpose,code_hash,expires_at,attempts) values($1,$2,'register','h',now()+interval '5 minutes',0)`,
        [ch, stranger],
      )
      const verified = await new CustomerVerificationRepository(app.get(Connections).db).verify({
        challenge: ch,
        fullName: 'New Person',
        key: vkey,
        requestHash: 'x' + vkey,
        matches: () => true,
        session: {
          hash: tokenHash(randomBytes(8).toString('hex')),
          device: 'd',
          expires: new Date(Date.now() + 3600_000),
        },
        correlation: randomUUID(),
      })
      assert.deepEqual([verified.status, verified.created], ['issued', true])
      const newP = (await q.query('select id from principal where phone=$1', [stranger])).rows[0].id
      made.push(newP)
      const bound = (await q.query('select delegate,version from representative where id=$1', [sid]))
        .rows[0]
      assert.deepEqual([bound.delegate, bound.version], [newP, 2])
      // The audit log says what was granted.
      const au = (
        await q.query(
          `select after_data from audit_event where action='request_delegate' AND target=$1`,
          [r1],
        )
      ).rows
      assert.equal(au.length, 2)
      assert.ok(!JSON.stringify(au).includes(d.phone))
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const cust = (
        await q.query('select id from customer where actor=any($1)', [made]).catch(() => ({ rows: [] }))
      ).rows.map((r) => r.id)
      await run('delete from audit_event where actor=any($1)', [made])
      await run('delete from representative where owner=any($1)', [cust])
      await run('delete from delegation_intent where owner=any($1)', [cust])
      await run('delete from job where id=any($1)', [L.jobs])
      await run('delete from request where id=any($1)', [L.requests])
      await run('delete from ownership where id=any($1)', [L.owns])
      await run('delete from vehicle where id=any($1)', [L.vehicles])
      await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
      await run('delete from challenge where id=any($1)', [L.challenges])
      await run('delete from dedup where key=any($1)', [keys])
      await run('delete from session_record where actor=any($1)', [made])
      await run('delete from customer where actor=any($1)', [made])
      await run('delete from staff where actor=any($1)', [made])
      await run('delete from principal where id=any($1)', [made])
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
    }
  },
)
