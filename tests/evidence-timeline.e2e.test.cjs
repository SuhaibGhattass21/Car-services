require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('timeline: owner and representative read published milestones', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'tl' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    jobs = [],
    requests = [],
    vehicles = [],
    lookups = []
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
      rep = await account('customer'),
      gone = await account('customer'),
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
    const job = async () => {
      const req = randomUUID(),
        id = randomUUID()
      requests.push(req)
      jobs.push(id)
      // Opened by staff on the customer's behalf: the owner is the customer, not the creator.
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state,creator,owner)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed',$4,$5)`,
        [req, 'R' + req.slice(0, 12), vehicle, staff.p, owner.id],
      )
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,state,owner) values($1,$2,$3,$4,$5,'active',$6)`,
        [id, 'J' + id.slice(0, 12), req, vehicle, staff.id, owner.id],
      )
      return { id, req }
    }
    const J = await job(),
      JE = await job()
    const delegate = async (j, who, revoked) =>
      q.query(
        `insert into representative(id,owner,request,name,phone,delegate,can_request,pickup,collection,authorized_at,revoked_at)
 values($1,$2,$3,'Rep','+201000000004',$4,false,true,true,now(),$5)`,
        [randomUUID(), owner.id, j.req, who.p, revoked ? new Date() : null],
      )
    await delegate(J, rep, false)
    await delegate(J, gone, true)
    const milestone = (j, code, minutesAgo, eta) =>
      q.query(
        `insert into milestone(id,job,code,message_ar,message_en,eta,publisher,published,created_at,updated_at)
 values($1,$2,$3,'ar','en '||$3,$4,$5,now()-($6::int*interval '1 minute'),now()-($6::int*interval '1 minute'),now()-($6::int*interval '1 minute'))`,
        [randomUUID(), j.id, code, eta ?? null, staff.id, minutesAgo],
      )
    await milestone(J, 'request_confirmed', 30)
    await milestone(J, 'dispatched', 20, new Date(Date.now() + 3600000))
    await milestone(J, 'arrived', 10)
    const get = (id, u, qs = '') =>
      fetch(`${root}/jobs/${id}/timeline${qs}`, {
        headers: u ? { authorization: 'Bearer ' + u.token } : {},
      })

    // The owner reads the published milestones in order, with only what is customer-safe
    const r = await get(J.id, owner)
    assert.equal(r.status, 200)
    const body = await r.json()
    assert.deepEqual(
      body.items.map((x) => x.code),
      ['request_confirmed', 'dispatched', 'arrived'],
    )
    assert.deepEqual(Object.keys(body.items[1]).sort(), [
      'code',
      'eta',
      'id',
      'message_ar',
      'message_en',
      'published',
    ])
    assert.equal(body.items[0].eta, undefined)
    assert.equal(body.next_cursor, undefined)
    assert.ok(!JSON.stringify(body).includes(staff.id)) // no publisher
    // A current representative reads the same; a revoked one, another customer and staff do not
    assert.equal((await (await get(J.id, rep)).json()).items.length, 3)
    assert.equal((await get(J.id, gone)).status, 404)
    assert.equal((await get(J.id, other)).status, 404)
    assert.equal((await get(JE.id, rep)).status, 404) // the delegation covers its own request only
    assert.equal((await get(J.id, staff)).status, 403)
    assert.equal((await get(J.id, null)).status, 401)
    assert.equal((await get('nope', owner)).status, 400)
    assert.equal((await get(randomUUID(), owner)).status, 404)
    // A job with nothing published yet is an empty timeline, not an error
    assert.deepEqual(await (await get(JE.id, owner)).json(), { items: [] })
    // Paging, and a cursor stays on its job
    const p1 = await (await get(J.id, owner, '?limit=2')).json()
    assert.deepEqual(
      p1.items.map((x) => x.code),
      ['request_confirmed', 'dispatched'],
    )
    assert.ok(p1.next_cursor)
    const p2 = await (
      await get(J.id, owner, '?limit=2&cursor=' + encodeURIComponent(p1.next_cursor))
    ).json()
    assert.deepEqual(
      p2.items.map((x) => x.code),
      ['arrived'],
    )
    assert.equal(p2.next_cursor, undefined)
    assert.equal(
      (await get(JE.id, owner, '?limit=2&cursor=' + encodeURIComponent(p1.next_cursor))).status,
      400,
    )
    assert.equal((await get(J.id, owner, '?bogus=1')).status, 400)
    assert.equal(
      (
        await (
          await get(J.id, owner, '?updated_after=' + new Date(Date.now() - 15 * 60000).toISOString())
        ).json()
      ).items.length,
      1,
    )
    // A revoked authorization ends access at once
    await q.query(`update representative set revoked_at=now() where delegate=$1`, [rep.p])
    assert.equal((await get(J.id, rep)).status, 404)
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from milestone where job=any($1)', [jobs])
    await run('delete from representative where request=any($1)', [requests])
    if (app) await app.close().catch(() => {})
    await run('delete from job where id=any($1)', [jobs])
    await run('delete from request where id=any($1)', [requests])
    await run('delete from vehicle where id=any($1)', [vehicles])
    await run('delete from lookup where id=any($1)', [[...lookups].reverse()])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
