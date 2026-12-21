require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'me representations: a delegate sees only their live authorizations',
  { timeout: 120000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'mr' + randomBytes(4).toString('hex'),
      dept = randomUUID(),
      made = [],
      L = { lookups: [], requests: [], reps: [] }
    let app
    const account = async (kind = 'customer', state = 'active') => {
      const p = randomUUID(),
        token = randomBytes(32).toString('base64url'),
        customer = randomUUID()
      made.push(p)
      await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,$5)`, [
        p,
        kind,
        kind === 'customer' ? null : 'st-' + tag,
        kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
        state,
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
      return { p, token, customer }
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
      const owner = await account(),
        closed = await account('customer', 'closed'),
        d1 = await account(),
        d2 = await account(),
        staff = await account('staff')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const root = (await app.getUrl()) + '/api/v1/me/representations'
      const call = (u, qs = '') =>
        fetch(root + qs, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
      const make = await lookup('make'),
        model = await lookup('model', make),
        vehicle = randomUUID()
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
        [vehicle, make, model, tag],
      )
      const rep = async (o, delegate, flags = {}, revoked = null) => {
        const request = randomUUID(),
          id = randomUUID()
        L.requests.push(request)
        L.reps.push(id)
        await q.query(
          `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','undecided','confirmed')`,
          [request, 'R' + randomUUID().slice(0, 12), o.customer, vehicle],
        )
        await q.query(
          `insert into representative(id,owner,request,name,phone,delegate,can_request,pickup,collection,authorized_at,revoked_at)
 values($1,$2,$3,'Rep','+201000000004',$4,$5,$6,$7,now(),$8)`,
          [
            id,
            o.customer,
            request,
            delegate.p,
            !!flags.can_request,
            !!flags.pickup,
            !!flags.collection,
            revoked,
          ],
        )
        return { id, request }
      }
      const r1 = await rep(owner, d1, { pickup: true }),
        r2 = await rep(owner, d1, { can_request: true, collection: true }),
        r3 = await rep(owner, d1, { pickup: true }, new Date()),
        r4 = await rep(owner, d2, { pickup: true }),
        r5 = await rep(closed, d1, { pickup: true })

      // Delegates only.
      assert.equal((await call(null)).status, 401)
      assert.equal((await call(staff)).status, 403)
      assert.equal((await call(d1, '?limit=0')).status, 400)
      assert.equal((await call(d1, '?cursor=garbage')).status, 400)

      // A delegate sees their live ones, in shape, and nothing revoked or from a closed owner.
      const res = await call(d1)
      assert.equal(res.status, 200)
      assert.equal(res.headers.get('cache-control'), 'no-store')
      const body = await res.json()
      assert.deepEqual(body.items.map((i) => i.id).sort(), [r1.id, r2.id].sort())
      assert.deepEqual(
        body.items.find((i) => i.id === r1.id),
        {
          id: r1.id,
          request: r1.request,
          pickup: true,
          collection: false,
          can_request: false,
        },
      )
      assert.deepEqual(
        body.items.find((i) => i.id === r2.id),
        {
          id: r2.id,
          request: r2.request,
          pickup: false,
          collection: true,
          can_request: true,
        },
      )
      assert.equal(body.next_cursor, undefined)
      for (const x of [r3, r4, r5]) assert.ok(!body.items.some((i) => i.id === x.id))
      assert.deepEqual(
        (await (await call(d2)).json()).items.map((i) => i.id),
        [r4.id],
      )
      // The owner is not the delegate, and a stranger sees nothing.
      assert.deepEqual((await (await call(owner)).json()).items, [])

      // Revoking takes effect at once.
      await q.query(`update representative set revoked_at=now() where id=$1`, [r2.id])
      assert.deepEqual(
        (await (await call(d1)).json()).items.map((i) => i.id),
        [r1.id],
      )

      // Paging and the updated_after filter.
      await q.query(`update representative set revoked_at=NULL where id=$1`, [r2.id])
      const p1 = await (await call(d1, '?limit=1')).json()
      assert.equal(p1.items.length, 1)
      assert.ok(p1.next_cursor)
      const p2 = await (await call(d1, '?limit=1&cursor=' + encodeURIComponent(p1.next_cursor))).json()
      assert.deepEqual([...p1.items, ...p2.items].map((i) => i.id).sort(), [r1.id, r2.id].sort())
      assert.equal(p2.next_cursor, undefined)
      const future = new Date(Date.now() + 3600_000).toISOString()
      assert.deepEqual(
        (await (await call(d1, '?updated_after=' + encodeURIComponent(future))).json()).items,
        [],
      )
      const past = new Date(Date.now() - 3600_000).toISOString()
      assert.equal(
        (await (await call(d1, '?updated_after=' + encodeURIComponent(past))).json()).items.length,
        2,
      )
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from representative where id=any($1)', [L.reps])
      await run('delete from request where id=any($1)', [L.requests])
      await run('delete from vehicle where normalized_plate=$1', ['NP' + tag])
      await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
      await run('delete from session_record where actor=any($1)', [made])
      await run('delete from customer where actor=any($1)', [made])
      await run('delete from staff where actor=any($1)', [made])
      await run('delete from principal where id=any($1)', [made])
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
    }
  },
)
