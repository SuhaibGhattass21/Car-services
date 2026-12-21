require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'jobs reclassify: one item changes service and affected quotes reopen',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'jr' + randomBytes(4).toString('hex'),
      deptA = randomUUID(),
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
        quotes: [],
        lines: [],
        tasks: [],
      }
    let app
    const account = async (kind, dept, grants = []) => {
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
      for (const d of [deptA, deptB])
        await q.query(
          `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
          [d, d.slice(0, 8) + tag],
        )
      const g = (scope) => [['post_jobs_id_reclassify', scope]]
      const ops = await account('staff', deptA, g('organization')),
        fin = await account('staff', deptB, g('organization')),
        tech = await account('staff', deptB, g('own')),
        coord = await account('staff', deptA, g('own')),
        nobody = await account('staff', deptA),
        cust = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/jobs'
      const reclass = (id, u, body, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url}/${id}/reclassify`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      }
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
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
        await q.query(
          `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,$6)`,
          [id, 'J' + id.slice(0, 12), req, vehicle, o.coordinator ?? ops.id, o.state ?? 'active'],
        )
        return { id, req }
      }
      const work = async (j, state = 'in_progress') => {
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
        return id
      }
      const [s1, s2, s3, s4] = [
        await newService(),
        await newService(),
        await newService(),
        await newService(),
      ]
      const offService = await newService()
      await q.query('update service set active=false where id=$1', [offService])
      const a = await job()
      const item = async (j, service) => {
        const id = randomUUID()
        L.items.push(id)
        await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
          id,
          j.req,
          service,
        ])
        return id
      }
      const workFor = async (j, it, state) => {
        const id = randomUUID()
        L.works.push(id)
        await q.query(`insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s',$5)`, [
          id,
          'W' + id.slice(0, 12),
          j.id,
          it,
          state,
        ])
        return id
      }
      const quote = async (j, w, state) => {
        const id = randomUUID(),
          line = randomUUID()
        L.quotes.push(id)
        L.lines.push(line)
        await q.query(
          `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state) values($1,$2,$3,1,'repair',$4,now()+interval '1 day','t','EGP',0,0,0,0,0,0,0,0,$5)`,
          [id, j.id, 'Q' + randomBytes(5).toString('hex'), policy, state],
        )
        await q.query(
          `insert into quote_line(id,quote,work,kind,description,qty,unit,cost,selling,discount,fee,total) values($1,$2,$3,'part','d',1,'ea',1,1,0,0,1)`,
          [line, id, w],
        )
        return id
      }
      const row = async (t, id) => (await q.query(`select * from ${t} where id=$1`, [id])).rows[0]
      const body = (it, o = {}) => ({ item: it, service: s2, reason: 'Wrong service was chosen', ...o })
      const i1 = await item(a, s1)
      await item(a, s3)

      // Access and validation.
      assert.equal((await reclass(a.id, null, body(i1))).status, 401)
      for (const u of [cust, nobody]) assert.equal((await reclass(a.id, u, body(i1))).status, 403)
      assert.equal((await reclass(a.id, ops, body(i1), { nokey: true })).status, 400)
      assert.equal((await reclass('nope', ops, body(i1))).status, 400)
      for (const b of [
        undefined,
        {},
        { item: i1, service: s2 },
        body(i1, { reason: ' ' }),
        body(i1, { item: 'x' }),
        body(i1, { service: 5 }),
        body(i1, { extra: 1 }),
      ])
        assert.equal((await reclass(a.id, ops, b)).status, 400, JSON.stringify(b))
      await refuse(await reclass(randomUUID(), ops, body(i1)), 404, 'NOT_FOUND')
      await refuse(await reclass(a.id, tech, body(i1)), 404, 'NOT_FOUND')
      await refuse(await reclass(a.id, ops, body(randomUUID())), 422, 'INVALID_ITEM')
      await refuse(await reclass(a.id, ops, body(await item(await job(), s1))), 422, 'INVALID_ITEM')
      await refuse(await reclass(a.id, ops, body(i1, { service: s1 })), 422, 'SAME_SERVICE')
      await refuse(await reclass(a.id, ops, body(i1, { service: s3 })), 422, 'DUPLICATE_SERVICE')
      await refuse(await reclass(a.id, ops, body(i1, { service: offService })), 422, 'INVALID_SERVICES')
      await refuse(
        await reclass(a.id, ops, body(i1, { service: randomUUID() })),
        422,
        'INVALID_SERVICES',
      )
      assert.equal((await row('request_item', i1)).service, s1)

      // Work that has started, or an approved quote, stops the change.
      const started = await job(),
        sItem = await item(started, s1)
      await workFor(started, sItem, 'in_progress')
      await refuse(await reclass(started.id, ops, body(sItem)), 409, 'WORK_STARTED')
      const locked = await job(),
        lItem = await item(locked, s1),
        lw = await workFor(locked, lItem, 'authorized')
      const approved = await quote(locked, lw, 'approved')
      await refuse(await reclass(locked.id, ops, body(lItem)), 409, 'QUOTE_LOCKED')
      assert.deepEqual(
        [
          (await row('work_order', lw)).state,
          (await row('quotation', approved)).state,
          (await row('request_item', lItem)).service,
        ],
        ['authorized', 'approved', s1],
      )
      await q.query(`update quotation set state='accepted' where id=$1`, [approved])
      await refuse(await reclass(locked.id, ops, body(lItem)), 409, 'QUOTE_LOCKED')

      // A clean change: planned work is cancelled, review and published quotes reopen, drafts are left alone.
      const w1 = await workFor(a, i1, 'pending'),
        w2 = await workFor(a, i1, 'authorized')
      const qReview = await quote(a, w1, 'review'),
        qPub = await quote(a, w2, 'published'),
        qDraft = await quote(a, w1, 'draft')
      const key = randomUUID()
      const ok = await reclass(a.id, ops, body(i1), { key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual([receipt.id, receipt.version, receipt.state], [i1, 2, 'reclassified'])
      assert.deepEqual(receipt.related.slice(0, 1), [a.id])
      assert.deepEqual([...receipt.related.slice(1)].sort(), [qReview, qPub].sort())
      assert.equal(ok.headers.get('etag'), '"2"')
      assert.deepEqual(
        [(await row('request_item', i1)).service, (await row('request_item', i1)).request],
        [s2, a.req],
      )
      assert.deepEqual(
        [(await row('work_order', w1)).state, (await row('work_order', w2)).state],
        ['cancelled', 'cancelled'],
      )
      assert.deepEqual(
        [
          (await row('quotation', qReview)).state,
          (await row('quotation', qPub)).state,
          (await row('quotation', qDraft)).state,
        ],
        ['draft', 'invalidated', 'draft'],
      )
      const audit = (
        await q.query(`select * from audit_event where target=$1 and action='job_reclassify'`, [i1])
      ).rows
      assert.deepEqual(
        [
          audit.length,
          audit[0].before_data.service,
          audit[0].after_data.service,
          audit[0].reason,
          audit[0].actor,
        ],
        [1, s1, s2, 'Wrong service was chosen', ops.p],
      )
      assert.deepEqual(await (await reclass(a.id, ops, body(i1), { key })).json(), receipt, 'replay')
      await refuse(
        await reclass(a.id, ops, body(i1, { service: s4 }), { key }),
        409,
        'IDEMPOTENCY_CONFLICT',
      )
      assert.equal((await row('request_item', i1)).service, s2)

      // Reach, and closed jobs.
      const own = await job({ coordinator: coord.id })
      const oi = await item(own, s1)
      assert.equal((await reclass(own.id, coord, body(oi))).status, 200)
      for (const state of ['closed', 'terminated']) {
        const j = await job({ state })
        await refuse(await reclass(j.id, ops, body(await item(j, s1))), 409, 'JOB_CLOSED')
      }
      void work
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from audit_event where target=any($1)', [L.items])
      await run('delete from quote_line where id=any($1)', [L.lines])
      await run('delete from quotation where id=any($1)', [L.quotes])
      await run('delete from task where id=any($1)', [L.tasks])
      await run('delete from work_order where id=any($1)', [L.works])
      await run('delete from request_item where id=any($1)', [L.items])
      await run('delete from job where id=any($1)', [L.jobs])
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
      await run('delete from department where id=any($1)', [[deptA, deptB]])
      await q.end().catch(() => {})
    }
  },
)
