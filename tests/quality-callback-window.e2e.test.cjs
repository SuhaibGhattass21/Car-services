require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('callback window: the owner sees the 14-day priority period', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'cw' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    jobs = [],
    requests = [],
    vehicles = [],
    lookups = [],
    custodies = [],
    handovers = []
  let app
  const account = async (kind) => {
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      id = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : 'st-' + p.slice(0, 8),
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
    ])
    if (kind === 'customer')
      await q.query(
        `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
        [id, p],
      )
    else
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [id, p, 'E' + p.slice(0, 8), dept],
      )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, id }
  }
  const lookup = async (family, parent = null) => {
    const id = randomUUID()
    lookups.push(id)
    await q.query(
      `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,'x','x',true)`,
      [id, family, 'c' + id.slice(0, 8), parent],
    )
    return id
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      dept,
      tag,
    ])
    const owner = await account('customer'),
      other = await account('customer'),
      staff = await account('staff')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const make = await lookup('make'),
      model = await lookup('model', make)
    const vehicle = randomUUID()
    vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    // closedDays: days since closure; custody: 'none' | 'draft' | 'verified' (days since the verified return)
    const job = async ({
      closed = null,
      custody = null,
      handoverDays = null,
      creator = owner,
      holder = owner,
    }) => {
      const req = randomUUID(),
        id = randomUUID()
      let cu = null
      requests.push(req)
      jobs.push(id)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state,creator)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed',$4)`,
        [req, 'R' + req.slice(0, 12), vehicle, creator.p],
      )
      if (custody) {
        cu = randomUUID()
        custodies.push(cu)
        await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),'returned')`, [
          cu,
          vehicle,
        ])
      }
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,custody,state,closed_at,owner)
 values($1,$2,$3,$4,$5,$6,$7,case when $8::int IS NULL then NULL else now()-($8::int*interval '1 day') end,$9)`,
        [
          id,
          'J' + id.slice(0, 12),
          req,
          vehicle,
          staff.id,
          cu,
          closed === null ? 'active' : 'closed',
          closed,
          holder.id,
        ],
      )
      if (custody) {
        const h = randomUUID()
        handovers.push(h)
        await q.query(
          `insert into handover(id,custody,job,kind,from_party,to_party,location,captured,verified_at,state)
 values($1,$2,$3,'return','a','b','l',now(),case when $4::int IS NULL then NULL else now()-($4::int*interval '1 day') end,$5)`,
          [h, cu, id, handoverDays, custody],
        )
      }
      return id
    }
    const get = (id, u = owner) =>
      fetch(`${root}/jobs/${id}/callback-window`, {
        headers: u ? { authorization: 'Bearer ' + u.token } : {},
      })
    const day = 86400000

    // Without custody the period starts when the job closes
    const J1 = await job({ closed: 3 })
    const r1 = await get(J1)
    assert.equal(r1.status, 200)
    const w1 = await r1.json()
    assert.equal(w1.priority, true)
    const closed = (
      await q.query('select closed_at from job where id=$1', [J1])
    ).rows[0].closed_at.getTime()
    assert.equal(Date.parse(w1.begins), closed)
    assert.equal(Date.parse(w1.ends) - Date.parse(w1.begins), 14 * day)
    assert.deepEqual(Object.keys(w1).sort(), ['begins', 'ends', 'priority'])
    // After the period it is shown but no longer priority
    const w2 = await (await get(await job({ closed: 20 }))).json()
    assert.equal(w2.priority, false)
    assert.ok(Date.parse(w2.ends) < Date.now())
    // Not started: no dates, no priority
    assert.deepEqual(await (await get(await job({}))).json(), { priority: false })
    // With custody it starts at the verified return handover, not at closure
    const J4 = await job({ closed: 30, custody: 'verified', handoverDays: 2 })
    const w4 = await (await get(J4)).json()
    assert.equal(w4.priority, true)
    const verified = (
      await q.query('select verified_at from handover where job=$1', [J4])
    ).rows[0].verified_at.getTime()
    assert.equal(Date.parse(w4.begins), verified)
    // A handover not yet verified starts nothing
    assert.deepEqual(
      await (await get(await job({ closed: 2, custody: 'pending', handoverDays: null }))).json(),
      {
        priority: false,
      },
    )
    // A job opened for the customer by staff still belongs to its owner, not to whoever created the request
    const J5 = await job({ closed: 1, creator: staff, holder: owner })
    assert.equal((await get(J5, owner)).status, 200)
    assert.equal((await get(J5, other)).status, 404)
    // Only the owner sees it
    assert.equal((await get(J1, other)).status, 404)
    assert.equal((await get(J1, staff)).status, 403)
    assert.equal((await get(J1, null)).status, 401)
    assert.equal((await get('nope')).status, 400)
    assert.equal((await get(randomUUID())).status, 404)
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from handover where id=any($1)', [handovers])
    await run('delete from job where id=any($1)', [jobs])
    await run('delete from custody where id=any($1)', [custodies])
    await run('delete from request where id=any($1)', [requests])
    await run('delete from vehicle where id=any($1)', [vehicles])
    await run('delete from lookup where id=any($1)', [[...lookups].reverse()])
    if (app) await app.close().catch(() => {})
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
