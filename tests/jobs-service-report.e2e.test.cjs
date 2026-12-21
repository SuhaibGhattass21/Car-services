require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'jobs service report: an owner reads what was done on released work',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'sr' + randomBytes(4).toString('hex'),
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
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [dept, tag],
      )
      const staff = await account('staff'),
        owner = await account('customer'),
        other = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/jobs'
      const get = (id, u) =>
        fetch(`${url}/${id}/service-report`, {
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
        const item = await ins(
          L.items,
          `insert into request_item(id,request,service) values($1,$2,$3)`,
          [j.req, svc],
        )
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

      const live = await job('released', owner.id),
        early = await job('active', owner.id),
        shut = await job('closed', owner.id),
        theirs = await job('released', other.id),
        unowned = await job('released', null)

      // Access.
      assert.equal((await get(live.id)).status, 401)
      assert.equal((await get(live.id, staff)).status, 403)
      assert.equal((await get('nope', owner)).status, 400)
      assert.equal((await get(randomUUID(), owner)).status, 404)
      assert.equal((await get(live.id, other)).status, 404)
      assert.equal((await get(unowned.id, owner)).status, 404)
      // Work that is not released yet is not reported.
      const notYet = await get(early.id, owner)
      assert.equal(notYet.status, 409)
      assert.equal((await notYet.json()).code, 'NOT_RELEASED')
      const bare = await get(live.id, owner)
      assert.equal(bare.status, 200)
      assert.equal(bare.headers.get('cache-control'), 'no-store')
      const b = await bare.json()
      assert.equal(b.id, live.id)
      assert.equal(b.ref, 'J' + live.id.slice(0, 12))
      assert.equal(b.closed_at, undefined)
      assert.deepEqual([b.completed_services, b.documents], [[], []])

      const provider = await ins(
        L.providers,
        `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'SECRET WORKSHOP','workshop',true,'+201000000009','a','[]','[]',true)`,
        [],
      )
      // A finished service: log, parts, quality check, files.
      const service = async (
        j,
        { result = 'pass', critical = false, state = 'completed', log = true } = {},
      ) => {
        const sv = randomUUID()
        L.services.push(sv)
        const [workflow, intake, qc] = L.templates
        await q.query(
          `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,true)`,
          [sv, 's' + sv.slice(0, 8), category, workflow, intake, qc, policy],
        )
        const item = await ins(
          L.items,
          `insert into request_item(id,request,service) values($1,$2,$3)`,
          [j.req, sv],
        )
        const w = await ins(
          L.works,
          `insert into work_order(id,ref,job,item,workshop,scope,notes,state) values($1,$2,$3,$4,$5,'INTERNAL SCOPE','INTERNAL NOTE',$6)`,
          ['W' + randomBytes(5).toString('hex'), j.id, item, provider, state],
        )
        if (log)
          await ins(
            L.logs,
            `insert into repair_log(id,work,technician,performed,tests,result,completed) values($1,$2,$3,$4,$5,'pass',now())`,
            [w, staff.id, 'did ' + w.slice(0, 4), 'tested ' + w.slice(0, 4)],
          )
        const sub = await ins(
          L.subs,
          `insert into submission(id,template,work,captured) values($1,$2,$3,now())`,
          [L.templates[2], w],
        )
        await ins(
          L.qcs,
          `insert into qc_report(id,work,form,method,reviewer,findings,critical,result) values($1,$2,$3,'remote',$4,'f',$5,$6)`,
          [w, sub, staff.id, critical, result],
        )
        return { w, item, sv }
      }
      const a = await service(live)
      const b2 = await service(live, { result: 'conditional' })
      await service(live, { result: 'fail' })
      await service(live, { critical: true })
      await service(live, { state: 'in_progress' })
      await service(live, { log: false })
      await service(theirs)
      for (const [w, name, qty] of [
        [a.w, 'Brake pad', 2],
        [a.w, 'Brake pad', 1],
        [a.w, 'Oil', 4],
      ])
        await ins(
          L.uses,
          `insert into consumption(id,work,description,qty,unit,technician) values($1,$2,$3,$4,'ea',$5)`,
          [w, name, qty, staff.id],
        )
      const aPub = await asset(),
        aPrivate = await asset(),
        aDirty = await asset('quarantined'),
        aOther = await asset()
      await attach(aPub, 'work_order', a.w, 'customer')
      await attach(aPrivate, 'work_order', a.w, 'operations')
      await attach(aDirty, 'work_order', a.w, 'customer')
      await attach(aOther, 'work_order', b2.w, 'customer')
      const iss = await invoice(live, 'issued')

      const r = await (await get(live.id, owner)).json()
      // The two passed services only, in creation order, with plain words.
      assert.equal(r.completed_services.length, 2)
      const [s1, s2] = r.completed_services
      assert.deepEqual(s1, {
        work: a.w,
        service: a.sv,
        description: 'did ' + a.w.slice(0, 4),
        tests: 'tested ' + a.w.slice(0, 4),
        parts: ['Brake pad', 'Oil'],
        evidence: [aPub],
      })
      assert.equal(s2.work, b2.w)
      assert.deepEqual([s2.parts, s2.evidence], [[], [aOther]])
      assert.deepEqual(r.documents, [iss, aPub, aOther].sort())
      // Nothing internal leaks.
      const text = JSON.stringify(r)
      for (const w of ['SECRET WORKSHOP', 'INTERNAL', 'workshop', 'cost', 'comment'])
        assert.ok(!text.includes(w), w)
      assert.deepEqual(Object.keys(r).sort(), ['completed_services', 'documents', 'id', 'ref'])

      // A closed job reports its closing time.
      const cs = await service(shut)
      await q.query(`update job set closed_at='2026-01-02T03:04:05Z' where id=$1`, [shut.id])
      const closed = await (await get(shut.id, owner)).json()
      assert.equal(closed.closed_at, '2026-01-02T03:04:05.000Z')
      assert.equal(closed.completed_services[0].work, cs.w)
      // Nobody else's report leaks through.
      const mine = await (await get(theirs.id, other)).json()
      assert.equal(mine.completed_services.length, 1)
      assert.deepEqual(mine.completed_services[0].evidence, [])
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
  },
)
