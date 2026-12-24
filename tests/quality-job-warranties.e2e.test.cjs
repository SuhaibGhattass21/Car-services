require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('job warranties: the owner reads recorded provider coverage', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'jw' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    policy = randomUUID(),
    made = [],
    templates = [],
    jobs = [],
    requests = [],
    vehicles = [],
    lookups = [],
    services = [],
    works = [],
    items = [],
    quotes = [],
    warranties = [],
    providers = []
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
      model = await lookup('model', make),
      category = await lookup('category')
    for (const kind of ['workflow', 'intake', 'qc']) {
      const id = randomUUID()
      templates.push(id)
      await q.query(
        `insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}','published')`,
        [id, kind, 't' + id.slice(0, 8)],
      )
    }
    await q.query(
      `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','draft')`,
      [policy, 'f' + tag],
    )
    const vehicle = randomUUID()
    vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const job = async (creator) => {
      const req = randomUUID(),
        id = randomUUID()
      requests.push(req)
      jobs.push(id)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state,creator)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed',$4)`,
        [req, 'R' + req.slice(0, 12), vehicle, creator.p],
      )
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,state,owner) values($1,$2,$3,$4,$5,'active',$6)`,
        [id, 'J' + id.slice(0, 12), req, vehicle, staff.id, creator.id],
      )
      return { id, req }
    }
    const provider = randomUUID()
    providers.push(provider)
    await q.query(
      `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'Secret Supplier','supplier',false,'+201000000009','a','[]','[]',true)`,
      [provider],
    )
    // One quotation per call; every warranty sits on a line of it.
    const covered = async (j, state, terms) => {
      const item = randomUUID(),
        wk = randomUUID(),
        svc = randomUUID(),
        qt = randomUUID(),
        line = randomUUID(),
        id = randomUUID(),
        [workflow, intake, qc] = templates
      services.push(svc)
      items.push(item)
      works.push(wk)
      quotes.push(qt)
      warranties.push(id)
      await q.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,true)`,
        [svc, 's' + svc.slice(0, 8), category, workflow, intake, qc, policy],
      )
      await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [item, j.req, svc])
      await q.query(
        `insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s','completed')`,
        [wk, 'W' + wk.slice(0, 12), j.id, item],
      )
      await q.query(
        `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state)
 values($1,$2,$3,1,'repair',$4,now()+interval '1 day','t','EGP',0,0,0,0,0,0,0,0,$5)`,
        [qt, j.id, 'Q' + randomBytes(5).toString('hex'), policy, state],
      )
      await q.query(
        `insert into quote_line(id,quote,work,kind,description,qty,unit,cost,selling,discount,fee,total)
 values($1,$2,$3,'part','Part',1,'ea',1,1,0,0,1)`,
        [line, qt, wk],
      )
      await q.query(
        `insert into warranty(id,line,provider,terms,starts,ends,start_event,exclusions) values($1,$2,$3,$4,now(),now()+interval '1 year','handover','Wear items')`,
        [id, line, provider, terms],
      )
      return { id, line }
    }
    const J = await job(owner),
      JX = await job(other),
      JE = await job(owner)
    const w1 = await covered(J, 'accepted', 'Pads: 6 months'),
      w2 = await covered(J, 'accepted', 'Rotors: 12 months'),
      wHidden = await covered(J, 'published', 'Not yet accepted'),
      wOther = await covered(JX, 'accepted', 'Other customer')
    const get = (id, u = owner, qs = '') =>
      fetch(`${root}/jobs/${id}/warranties${qs}`, {
        headers: u ? { authorization: 'Bearer ' + u.token } : {},
      })

    const r = await get(J.id)
    assert.equal(r.status, 200)
    const body = await r.json()
    assert.deepEqual(body.items.map((x) => x.id).sort(), [w1.id, w2.id].sort())
    const x = body.items.find((i) => i.id === w1.id)
    assert.deepEqual(Object.keys(x).sort(), [
      'ends',
      'exclusions',
      'id',
      'line',
      'start_event',
      'starts',
      'terms',
    ])
    assert.equal(x.terms, 'Pads: 6 months')
    assert.equal(x.line, w1.line)
    assert.equal(x.start_event, 'handover')
    assert.equal(x.exclusions, 'Wear items')
    assert.ok(!JSON.stringify(body).includes('Secret Supplier'))
    assert.ok(!body.items.some((i) => i.id === wHidden.id || i.id === wOther.id))
    assert.equal(body.next_cursor, undefined)
    // Paging
    const p1 = await (await get(J.id, owner, '?limit=1')).json()
    assert.equal(p1.items.length, 1)
    assert.ok(p1.next_cursor)
    const p2 = await (
      await get(J.id, owner, '?limit=1&cursor=' + encodeURIComponent(p1.next_cursor))
    ).json()
    assert.equal(p2.items.length, 1)
    assert.notEqual(p2.items[0].id, p1.items[0].id)
    // A cursor from another job is refused
    assert.equal(
      (await get(JE.id, owner, '?limit=1&cursor=' + encodeURIComponent(p1.next_cursor))).status,
      400,
    )
    assert.deepEqual(await (await get(JE.id)).json(), { items: [] })
    assert.equal((await get(J.id, owner, '?bogus=1')).status, 400)
    // Only the owner
    assert.equal((await get(J.id, other)).status, 404)
    assert.equal((await get(J.id, staff)).status, 403)
    assert.equal((await get(J.id, null)).status, 401)
    assert.equal((await get('nope')).status, 400)
    assert.equal((await get(randomUUID())).status, 404)
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from warranty where id=any($1)', [warranties])
    await run('delete from quote_line where quote=any($1)', [quotes])
    await run('delete from quotation where id=any($1)', [quotes])
    if (app) await app.close().catch(() => {})
    await run('delete from work_order where id=any($1)', [works])
    await run('delete from request_item where id=any($1)', [items])
    await run('delete from job where id=any($1)', [jobs])
    await run('delete from request where id=any($1)', [requests])
    await run('delete from vehicle where id=any($1)', [vehicles])
    await run('delete from service where id=any($1)', [services])
    await run('delete from template where id=any($1)', [templates])
    await run('delete from policy where id=$1', [policy])
    await run('delete from provider where id=any($1)', [providers])
    await run('delete from lookup where id=any($1)', [[...lookups].reverse()])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
