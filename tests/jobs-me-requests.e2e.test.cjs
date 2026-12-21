require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('me requests: a customer lists only their own requests', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'mr' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    policy = randomUUID(),
    made = [],
    L = {
      lookups: [],
      templates: [],
      services: [],
      vehicles: [],
      requests: [],
      jobs: [],
      items: [],
      works: [],
      custody: [],
      subs: [],
      qcs: [],
      invoices: [],
      quotes: [],
      lines: [],
      warranties: [],
      providers: [],
      handovers: [],
      assets: [],
      attachments: [],
      exceptions: [],
      surveys: [],
      logs: [],
      uses: [],
    }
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
    L.lookups.push(id)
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
    const staff = await account('staff'),
      owner = await account('customer'),
      other = await account('customer'),
      empty = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/me/requests'
    const get = (id, u) =>
      fetch(`${url}${id}`, {
        headers: u ? { authorization: 'Bearer ' + u.token } : {},
      })
    const make = await lookup('make'),
      model = await lookup('model', make),
      category = await lookup('category')
    for (const kind of ['workflow', 'intake', 'qc']) {
      const id = randomUUID()
      L.templates.push(id)
      await q.query(
        `insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}','published')`,
        [id, kind, 't' + id.slice(0, 8)],
      )
    }
    await q.query(
      `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','draft')`,
      [policy, 'f' + tag],
    )
    const svc = randomUUID()
    L.services.push(svc)
    {
      const [workflow, intake, qc] = L.templates
      await q.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,true)`,
        [svc, 's' + svc.slice(0, 8), category, workflow, intake, qc, policy],
      )
    }
    const vehicle = randomUUID()
    L.vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const custody = randomUUID()
    L.custody.push(custody)
    await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),'held')`, [
      custody,
      vehicle,
    ])
    const job = async (state, ownerId) => {
      const req = randomUUID(),
        id = randomUUID()
      L.requests.push(req)
      L.jobs.push(id)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed')`,
        [req, 'R' + req.slice(0, 12), vehicle],
      )
      await q.query(
        `insert into job(id,ref,request,vehicle,owner,coordinator,state) values($1,$2,$3,$4,$5,$6,$7)`,
        [id, 'J' + id.slice(0, 12), req, vehicle, ownerId, staff.id, state],
      )
      return { id, req }
    }
    const ins = async (list, sql, args) => {
      const id = randomUUID()
      list.push(id)
      await q.query(sql, [id, ...args])
      return id
    }
    const quote = (j, state) =>
      ins(
        L.quotes,
        `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state) values($1,$2,$3,1,'repair',$4,now()+interval '1 day','t','EGP',0,0,0,0,0,0,0,0,$5)`,
        [j.id, 'Q' + randomBytes(5).toString('hex'), policy, state],
      )
    const invoice = (j, state) =>
      ins(
        L.invoices,
        `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state) values($1,$2,1,$3,'EGP',0,0,10,$4)`,
        ['I' + randomBytes(5).toString('hex'), j.id, state],
      )
    const handover = (j, state) =>
      ins(
        L.handovers,
        `insert into handover(id,custody,job,kind,from_party,to_party,location,captured,state) values($1,$2,$3,'pickup','a','b','l',now(),$4)`,
        [custody, j.id, state],
      )
    const work = async (j) => {
      const item = await ins(L.items, `insert into request_item(id,request,service) values($1,$2,$3)`, [
        j.req,
        svc,
      ])
      return ins(
        L.works,
        `insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s','completed')`,
        ['W' + randomBytes(5).toString('hex'), j.id, item],
      )
    }
    const asset = async (state = 'clean') =>
      ins(
        L.assets,
        `insert into asset(id,object_key,media_type,bytes,checksum,state) values($1,$2,'image/png',1,'c',$3)`,
        ['k/' + randomBytes(8).toString('hex'), state],
      )
    const attach = async (a, type, target, visibility) =>
      ins(
        L.attachments,
        `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,$3,$4,'p',$5)`,
        [a, type, target, visibility],
      )

    const req = async (state, ownerId, o = {}) => {
      const id = randomUUID()
      L.requests.push(id)
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,preferred_at,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app',$5,false,'SECRET ISSUE','addr',$6,$7,$8)`,
        [
          id,
          'R' + id.slice(0, 12),
          ownerId,
          vehicle,
          o.priority ?? 'scheduled',
          o.method ?? 'pickup',
          o.at ?? null,
          state,
        ],
      )
      return id
    }
    const mine = []
    for (const st of ['submitted', 'review', 'fees', 'held', 'confirmed', 'declined', 'cancelled'])
      mine.push(
        await req(
          st,
          owner.id,
          st === 'review' ? { priority: 'emergency', method: 'tow', at: '2026-03-04T05:06:07Z' } : {},
        ),
      )
    const theirs = await req('submitted', other.id)
    await req('submitted', null)
    for (const [n, id] of mine.entries())
      await q.query(`update request set updated_at=now()+($2::int*interval '1 minute') where id=$1`, [
        id,
        n,
      ])

    // Access.
    assert.equal((await get('')).status, 401)
    assert.equal((await get('', staff)).status, 403)
    for (const bad of ['?limit=0', '?limit=x', '?cursor=zzz', '?updated_after=nope'])
      assert.equal((await get(bad, owner)).status, 400, bad)
    const all = await get('', owner)
    assert.equal(all.status, 200)
    assert.equal(all.headers.get('cache-control'), 'no-store')
    const page = await all.json()
    assert.deepEqual(
      page.items.map((x) => x.id),
      mine,
    )
    assert.equal(page.next_cursor, undefined)
    assert.deepEqual(page.items[0], {
      id: mine[0],
      ref: 'R' + mine[0].slice(0, 12),
      priority: 'scheduled',
      method: 'pickup',
      state: 'submitted',
    })
    assert.deepEqual(page.items[1], {
      id: mine[1],
      ref: 'R' + mine[1].slice(0, 12),
      priority: 'emergency',
      method: 'tow',
      state: 'review',
      preferred_at: '2026-03-04T05:06:07.000000Z',
    })
    // Nothing internal leaks.
    assert.ok(!JSON.stringify(page).includes('SECRET'))
    assert.deepEqual(
      (await (await get('', other)).json()).items.map((x) => x.id),
      [theirs],
    )
    assert.deepEqual((await (await get('', empty)).json()).items, [])
    // Paging.
    const next = async (p) =>
      (await get('?limit=3&cursor=' + encodeURIComponent(p.next_cursor), owner)).json()
    const p1 = await (await get('?limit=3', owner)).json()
    assert.deepEqual(
      p1.items.map((x) => x.id),
      mine.slice(0, 3),
    )
    const p2 = await next(p1)
    assert.deepEqual(
      p2.items.map((x) => x.id),
      mine.slice(3, 6),
    )
    const p3 = await next(p2)
    assert.deepEqual(
      p3.items.map((x) => x.id),
      mine.slice(6),
    )
    assert.equal(p3.next_cursor, undefined)
    const stolen = await (
      await get('?limit=3&cursor=' + encodeURIComponent(p1.next_cursor), other)
    ).json()
    assert.deepEqual(stolen.items, [])
    const since = await (
      await get(
        '?updated_after=' + encodeURIComponent(new Date(Date.now() + 4.5 * 60000).toISOString()),
        owner,
      )
    ).json()
    assert.deepEqual(
      since.items.map((x) => x.id),
      mine.slice(5),
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from attachment where id=any($1)', [L.attachments])
    await run('delete from asset where id=any($1)', [L.assets])
    await run('delete from consumption where id=any($1)', [L.uses])
    await run('delete from repair_log where id=any($1)', [L.logs])
    await run('delete from qc_report where id=any($1)', [L.qcs])
    await run('delete from submission where id=any($1)', [L.subs])
    await run('delete from invoice where id=any($1)', [L.invoices])
    await run('delete from work_order where id=any($1)', [L.works])
    await run('delete from provider where id=any($1)', [L.providers])
    await run('delete from request_item where id=any($1)', [L.items])
    await run('delete from job where id=any($1)', [L.jobs])
    await run('delete from custody where id=any($1)', [L.custody])
    await run('delete from request where id=any($1)', [L.requests])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from service where id=any($1)', [L.services])
    await run('delete from template where id=any($1)', [L.templates])
    await run('delete from policy where id=$1', [policy])
    await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
