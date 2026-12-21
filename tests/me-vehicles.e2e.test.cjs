require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('me vehicles: a customer sees the vehicles they own now', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'mv' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    L = { lookups: [], vehicles: [], owns: [] }
  let app
  const account = async (kind = 'customer') => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      customer = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : 'st-' + tag,
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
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
    const a = await account(),
      b = await account(),
      staff = await account('staff')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1/me/vehicles'
    const call = (u, qs = '') =>
      fetch(root + qs, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const make = await lookup('make'),
      model = await lookup('model', make),
      color = await lookup('color')
    const own = async (c, n, o = {}, ends = null) => {
      const id = randomUUID()
      L.vehicles.push(id)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate,color,mileage,vin,notes) values($1,$2,$3,2020,$4,$5,$6,$7,$8,$9)`,
        [
          id,
          make,
          model,
          'Plate ' + n,
          'NP' + n + tag,
          o.color ?? null,
          o.mileage ?? null,
          o.vin ?? null,
          o.notes ?? null,
        ],
      )
      const ow = randomUUID()
      L.owns.push(ow)
      await q.query(
        `insert into ownership(id,customer,vehicle,starts,declaration,ends) values($1,$2,$3,now()-interval '2 day',now(),$4)`,
        [ow, c.customer, id, ends],
      )
      return id
    }
    const v1 = await own(a, 1, {
        color,
        mileage: 1500,
        vin: 'VIN12345678901234',
        notes: 'internal note',
      }),
      v2 = await own(a, 2),
      old = await own(a, 3, {}, new Date(Date.now() - 3600_000)),
      other = await own(b, 4)

    // Customers only.
    assert.equal((await call(null)).status, 401)
    assert.equal((await call(staff)).status, 403)
    assert.equal((await call(a, '?limit=0')).status, 400)
    assert.equal((await call(a, '?cursor=garbage')).status, 400)

    const res = await call(a)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const { items } = await res.json()
    assert.deepEqual(items.map((i) => i.id).sort(), [v1, v2].sort())
    assert.deepEqual(
      items.find((i) => i.id === v1),
      {
        id: v1,
        make,
        model,
        model_year: 2020,
        plate: 'Plate 1',
        color,
        mileage: 1500,
      },
    )
    // Optional fields are left out, and nothing internal leaks.
    assert.deepEqual(Object.keys(items.find((i) => i.id === v2)).sort(), [
      'id',
      'make',
      'model',
      'model_year',
      'plate',
    ])
    assert.ok(
      !JSON.stringify(items).includes('internal note') && !JSON.stringify(items).includes('VIN1234'),
    )
    // A vehicle whose ownership ended is gone. Someone else's never shows.
    assert.ok(!items.some((i) => [old, other].includes(i.id)))
    assert.deepEqual(
      (await (await call(b)).json()).items.map((i) => i.id),
      [other],
    )

    // A transfer away removes it at once.
    await q.query(`update ownership set ends=now() where vehicle=$1 AND ends IS NULL`, [v2])
    assert.deepEqual(
      (await (await call(a)).json()).items.map((i) => i.id),
      [v1],
    )
    await q.query(`update ownership set ends=NULL where vehicle=$1 AND customer=$2`, [v2, a.customer])

    // Paging and updated_after.
    const p1 = await (await call(a, '?limit=1')).json()
    assert.equal(p1.items.length, 1)
    assert.ok(p1.next_cursor)
    const p2 = await (await call(a, '?limit=1&cursor=' + encodeURIComponent(p1.next_cursor))).json()
    assert.deepEqual([...p1.items, ...p2.items].map((i) => i.id).sort(), [v1, v2].sort())
    assert.equal(p2.next_cursor, undefined)
    const enc = (d) => '?updated_after=' + encodeURIComponent(d.toISOString())
    assert.deepEqual((await (await call(a, enc(new Date(Date.now() + 3600_000)))).json()).items, [])
    assert.equal((await (await call(a, enc(new Date(Date.now() - 3600_000)))).json()).items.length, 2)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from ownership where id=any($1)', [L.owns])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
