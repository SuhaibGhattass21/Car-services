require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('request items: staff read the services chosen on a request', { timeout: 180000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'ri' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    deptB = randomUUID(),
    policy = randomUUID(),
    made = [],
    keys = [],
    roles = [],
    L = {
      lookups: [],
      templates: [],
      services: [],
      vehicles: [],
      requests: [],
      jobs: [],
      items: [],
      works: [],
      holds: [],
      custody: [],
      subs: [],
      qcs: [],
      invoices: [],
      payments: [],
      tasks: [],
      subs2: [],
    }
  let app
  const account = async (kind, grants = []) => {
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
    else {
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [id, p, 'E' + p.slice(0, 8), dept],
      )
      if (grants.length) {
        const r = randomUUID()
        roles.push(r)
        await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
          r,
          'r' + r.slice(0, 12) + tag,
        ])
        for (const [op, scope] of grants)
          await q.query(
            `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
            [randomUUID(), r, op, scope],
          )
        await q.query(
          `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
          [randomUUID(), id, r],
        )
      }
    }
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
    const all = await account('staff', [
        ['get_request_items', 'organization'],
        ['get_request_items_id', 'organization'],
      ]),
      dep = await account('staff', [
        ['get_request_items', 'department'],
        ['get_request_items_id', 'department'],
      ]),
      mine = await account('staff', [
        ['get_request_items', 'own'],
        ['get_request_items_id', 'own'],
      ]),
      coord = await account('staff', [
        ['get_request_items', 'own'],
        ['get_request_items_id', 'own'],
      ]),
      nobody = await account('staff'),
      cust = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/request-items'
    const get = (p, u) => fetch(url + p, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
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
    const newService = async () => {
      const svc = randomUUID(),
        [workflow, intake, qc] = L.templates
      L.services.push(svc)
      await q.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,true)`,
        [svc, 's' + svc.slice(0, 8), category, workflow, intake, qc, policy],
      )
      return svc
    }
    const vehicle = randomUUID()
    L.vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const job = async (o = {}) => {
      const req = randomUUID(),
        id = randomUUID()
      L.requests.push(req)
      L.jobs.push(id)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed')`,
        [req, 'R' + req.slice(0, 12), vehicle],
      )
      let custody = null
      if (o.custody) {
        custody = randomUUID()
        L.custody.push(custody)
        await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),$3)`, [
          custody,
          vehicle,
          o.custody,
        ])
      }
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,custody,state) values($1,$2,$3,$4,$5,$6,$7)`,
        [id, 'J' + id.slice(0, 12), req, vehicle, o.coordinator ?? ops.id, custody, o.state ?? 'active'],
      )
      return { id, req }
    }
    const work = async (j, state, qc = []) => {
      const item = randomUUID(),
        id = randomUUID()
      L.items.push(item)
      L.works.push(id)
      await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
        item,
        j.req,
        await newService(),
      ])
      await q.query(`insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s',$5)`, [
        id,
        'W' + id.slice(0, 12),
        j.id,
        item,
        state,
      ])
      for (const [result, critical, age] of qc ?? []) {
        const sub = randomUUID(),
          rep = randomUUID()
        L.subs.push(sub)
        L.qcs.push(rep)
        await q.query(`insert into submission(id,template,work,captured) values($1,$2,$3,now())`, [
          sub,
          L.templates[2],
          id,
        ])
        await q.query(
          `insert into qc_report(id,work,form,method,reviewer,findings,critical,result,created_at) values($1,$2,$3,'remote',$4,'f',$5,$6,now()-($7::int*interval '1 minute'))`,
          [rep, id, sub, ops.id, critical, result, age],
        )
      }
      return id
    }
    const row = async (id) => (await q.query('select * from job where id=$1', [id])).rows[0]

    const role = randomUUID()
    roles.push(role)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [role, 'tk' + tag])
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B2',true)`, [
      deptB,
      tag + 'b',
    ])
    const task = async (col, id, department, owner = null) => {
      const t = randomUUID()
      L.tasks.push(t)
      await q.query(
        `insert into task(id,department,role,${col},kind,target_type,target,owner,state) values($1,$2,$3,$4,'k','t',$5,$6,'queued')`,
        [t, department, role, id, randomUUID(), owner],
      )
    }
    const request = async () => {
      const id = randomUUID()
      L.requests.push(id)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','submitted')`,
        [id, 'R' + id.slice(0, 12), vehicle],
      )
      return id
    }
    const item = async (req, o = {}) => {
      const id = randomUUID(),
        sv = o.service ?? (await newService())
      L.items.push(id)
      let form = null
      if (o.form) {
        form = randomUUID()
        L.subs.push(form)
        await q.query(`insert into submission(id,template,request,captured) values($1,$2,$3,now())`, [
          form,
          L.templates[1],
          req,
        ])
      }
      await q.query(`insert into request_item(id,request,service,detail,form) values($1,$2,$3,$4,$5)`, [
        id,
        req,
        sv,
        o.detail ?? null,
        form,
      ])
      return { id, service: sv, form }
    }
    const r1 = await request(),
      r2 = await request(),
      r3 = await request(),
      r4 = await request()
    const i1 = await item(r1, { detail: 'noisy brakes', form: true }),
      i2 = await item(r1),
      i3 = await item(r2),
      i4 = await item(r3),
      i5 = await item(r4)
    // r2 is reached through a job's coordinator, r3 by a department task, r4 by an assigned task.
    const jobId = randomUUID()
    L.jobs.push(jobId)
    await q.query(
      `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,'active')`,
      [jobId, 'J' + tag, r2, vehicle, coord.id],
    )
    await task('request', r3, dept)
    await task('request', r4, deptB, mine.id)
    await task('request', r1, deptB)

    // Access.
    assert.equal((await get('')).status, 401)
    assert.equal((await get('/' + i1.id)).status, 401)
    for (const u of [cust, nobody]) {
      assert.equal((await get('', u)).status, 403)
      assert.equal((await get('/' + i1.id, u)).status, 403)
    }
    assert.equal((await get('/nope', all)).status, 400)
    assert.equal((await get('/' + randomUUID(), all)).status, 404)
    for (const bad of [
      '?limit=0',
      '?request=nope',
      '?service=1',
      '?form=x',
      '?cursor=zzz',
      '?updated_after=no',
    ])
      assert.equal((await get(bad, all)).status, 400, bad)

    // Reading one.
    const one = await get('/' + i1.id, all)
    assert.equal(one.status, 200)
    assert.equal(one.headers.get('etag'), '"1"')
    assert.equal(one.headers.get('cache-control'), 'no-store')
    const rec = await one.json()
    assert.deepEqual(
      { ...rec, created_at: !!rec.created_at, updated_at: !!rec.updated_at },
      {
        id: i1.id,
        version: 1,
        created_at: true,
        updated_at: true,
        request: r1,
        service: i1.service,
        detail: 'noisy brakes',
        form: i1.form,
      },
    )
    const bare = await (await get('/' + i2.id, all)).json()
    assert.deepEqual([bare.detail, bare.form], [undefined, undefined])

    // Reach.
    const ids = async (p, u) => (await (await get(p, u)).json()).items.map((x) => x.id)
    const mine1 = [i1.id, i2.id, i3.id, i4.id, i5.id]
    const list = async (u) => (await ids('?request=' + [r1, r2, r3, r4].join(''), u), 0)
    void list
    const inReqs = async (u) => {
      const out = []
      for (const r of [r1, r2, r3, r4]) out.push(...(await ids('?request=' + r, u)))
      return out.sort()
    }
    assert.deepEqual(await inReqs(all), [...mine1].sort())
    assert.deepEqual(await inReqs(dep), [i4.id].sort())
    assert.deepEqual(await inReqs(mine), [i5.id])
    assert.deepEqual(await inReqs(coord), [i3.id])
    assert.equal((await get('/' + i4.id, dep)).status, 200)
    for (const [u, id] of [
      [dep, i1.id],
      [mine, i4.id],
      [coord, i5.id],
      [dep, i5.id],
    ])
      assert.equal((await get('/' + id, u)).status, 404)

    // Filters.
    assert.deepEqual(await ids('?request=' + r1, all), [i1.id, i2.id])
    assert.deepEqual(await ids('?service=' + i3.service, all), [i3.id])
    assert.deepEqual(await ids('?form=' + i1.form, all), [i1.id])
    assert.deepEqual(await ids('?form=' + randomUUID(), all), [])
    // Paging within one request, then updated_after.
    await q.query(`update request_item set updated_at=now()+interval '1 minute' where id=$1`, [i2.id])
    const p1 = await (await get('?request=' + r1 + '&limit=1', all)).json()
    assert.deepEqual(
      p1.items.map((x) => x.id),
      [i1.id],
    )
    const p2 = await (
      await get('?request=' + r1 + '&limit=1&cursor=' + encodeURIComponent(p1.next_cursor), all)
    ).json()
    assert.deepEqual(
      p2.items.map((x) => x.id),
      [i2.id],
    )
    assert.equal(p2.next_cursor, undefined)
    const stale = await get(
      '?request=' + r2 + '&limit=1&cursor=' + encodeURIComponent(p1.next_cursor),
      all,
    )
    assert.equal(stale.status, 400, 'a cursor belongs to its filters')
    assert.deepEqual(
      await ids(
        '?request=' +
          r1 +
          '&updated_after=' +
          encodeURIComponent(new Date(Date.now() + 30000).toISOString()),
        all,
      ),
      [i2.id],
    )
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from task where id=any($1)', [L.tasks])
    await run('delete from quotation where id=any($1)', [L.quotes])
    await run('delete from qc_report where id=any($1)', [L.qcs])
    await run('delete from submission where id=any($1)', [L.subs])
    await run('delete from work_order where id=any($1)', [L.works])
    await run('delete from request_item where id=any($1)', [L.items])
    await run('delete from submission where id=any($1)', [L.subs])
    await run('delete from department where id=$1', [deptB])
    await run('delete from job where id=any($1)', [L.jobs])
    await run('delete from custody where id=any($1)', [L.custody])
    await run('delete from request where id=any($1)', [L.requests])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from service where id=any($1)', [L.services])
    await run('delete from template where id=any($1)', [L.templates])
    await run('delete from policy where id=$1', [policy])
    await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
    await run('delete from dedup where key=any($1)', [keys])
    await run('delete from staff_role where role=any($1)', [roles])
    await run('delete from grant_rule where role=any($1)', [roles])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from customer where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from role where id=any($1)', [roles])
    await run('delete from department where id=$1', [dept])
    await q.end().catch(() => {})
  }
})
