require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'request items: the owner, a representative and staff in reach list the services on a request',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'rp' + randomBytes(4).toString('hex'),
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
        owns: [],
        reps: [],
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
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [dept, tag],
      )
      const all = await account('staff', [['get_requests_id_items', 'organization']]),
        dep = await account('staff', [['get_requests_id_items', 'department']]),
        mine = await account('staff', [['get_requests_id_items', 'own']]),
        nobody = await account('staff'),
        owner = await account('customer'),
        other = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
      const list = (id, u, qs = '') =>
        fetch(`${url}/${id}/items${qs}`, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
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
          [
            id,
            'J' + id.slice(0, 12),
            req,
            vehicle,
            o.coordinator ?? ops.id,
            custody,
            o.state ?? 'active',
          ],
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

      const req = async (ownerId, state = 'submitted', o = {}) => {
        const id = randomUUID()
        L.requests.push(id)
        await q.query(
          `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state,creator)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','pickup',$5,$6)`,
          [id, 'R' + id.slice(0, 12), ownerId, vehicle, state, o.creator ?? null],
        )
        return id
      }
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const s1 = await newService(),
        s2 = await newService(),
        s3 = await newService()
      const withItems = async (ownerId, o = {}) => {
        const id = await req(ownerId, 'review', o)
        const ids = []
        for (const sv of [s1, s2, s3]) {
          const item = randomUUID()
          ids.push(item)
          L.items.push(item)
          await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [item, id, sv])
          await q.query(
            `update request_item set updated_at=now()+($2::int*interval '1 second') where id=$1`,
            [item, ids.length],
          )
        }
        return { id, ids }
      }
      const a = await withItems(owner.id, { creator: mine.p })
      const own = async (u, id = a.id, qs = '') => {
        const r = await list(id, u, qs)
        assert.equal(r.status, 200, JSON.stringify(await r.clone().json()))
        assert.equal(r.headers.get('cache-control'), 'no-store')
        return r.json()
      }

      // Access and shape.
      assert.equal((await list(a.id, null)).status, 401)
      assert.equal((await list(a.id, nobody)).status, 403)
      assert.equal((await list('nope', all)).status, 400)
      for (const qs of ['?limit=0', '?limit=101', '?x=1', '?updated_after=soon', '?cursor=junk'])
        assert.equal((await list(a.id, all, qs)).status, 400, qs)
      await refuse(await list(randomUUID(), all), 404, 'NOT_FOUND')
      await refuse(await list(a.id, dep), 404, 'NOT_FOUND')
      await refuse(await list(a.id, other), 404, 'NOT_FOUND')

      // The owner sees every item with only the contract fields.
      const mineView = await own(owner)
      assert.deepEqual(
        mineView.items.map((x) => x.id),
        a.ids,
      )
      assert.deepEqual(Object.keys(mineView.items[0]).sort(), ['id', 'request', 'service'])
      assert.deepEqual(
        mineView.items.map((x) => x.service),
        [s1, s2, s3],
      )
      assert.equal(
        mineView.items.every((x) => x.request === a.id),
        true,
      )
      assert.equal('next_cursor' in mineView, false)
      // A linked form shows up on its item.
      const form = randomUUID()
      L.subs.push(form)
      await q.query(`insert into submission(id,template,request,captured) values($1,$2,$3,now())`, [
        form,
        L.templates[1],
        a.id,
      ])
      await q.query(`update request_item set form=$2 where id=$1`, [a.ids[0], form])
      assert.deepEqual(
        (await own(owner)).items.map((x) => x.form),
        [form, undefined, undefined],
      )
      assert.deepEqual(Object.keys((await own(owner)).items[0]).sort(), [
        'form',
        'id',
        'request',
        'service',
      ])
      // Staff in reach see the same items.
      assert.deepEqual(
        (await own(all)).items.map((x) => x.id),
        a.ids,
      )
      assert.deepEqual(
        (await own(mine)).items.map((x) => x.id),
        a.ids,
      )

      // Paging follows the cursor and stays on this request.
      const first = await own(all, a.id, '?limit=2')
      assert.deepEqual([first.items.length, typeof first.next_cursor], [2, 'string'])
      const second = await own(all, a.id, '?limit=2&cursor=' + encodeURIComponent(first.next_cursor))
      assert.deepEqual(
        [...first.items, ...second.items].map((x) => x.id),
        a.ids,
      )
      assert.equal('next_cursor' in second, false)
      const elsewhere = await withItems(owner.id, { creator: mine.p })
      assert.equal(
        (await list(elsewhere.id, all, '?cursor=' + encodeURIComponent(first.next_cursor))).status,
        400,
      )
      const after = await own(
        all,
        a.id,
        '?updated_after=' + encodeURIComponent(new Date(Date.now() + 2500).toISOString()),
      )
      assert.equal(after.items.length <= 1, true)

      // A representative with a current authorization sees them. A revoked one does not.
      const rep = randomUUID()
      L.reps.push(rep)
      await q.query(
        `insert into representative(id,owner,request,name,phone,delegate,can_request,pickup,collection,authorized_at) values($1,$2,$3,'R','+201000000009',$4,true,true,true,now())`,
        [rep, owner.id, a.id, other.p],
      )
      assert.deepEqual(
        (await own(other)).items.map((x) => x.id),
        a.ids,
      )
      await refuse(await list(elsewhere.id, other), 404, 'NOT_FOUND')
      await q.query(`update representative set revoked_at=now() where id=$1`, [rep])
      await refuse(await list(a.id, other), 404, 'NOT_FOUND')

      // Staff reach: creator, task department, task owner, coordinator.
      const b = await withItems(owner.id, { creator: other.p })
      await refuse(await list(b.id, mine), 404, 'NOT_FOUND')
      await refuse(await list(b.id, dep), 404, 'NOT_FOUND')
      const task = randomUUID()
      await q.query(
        `insert into task(id,department,role,request,kind,target_type,target,state) values($1,$2,$3,$4,'request_review','request',$4,'queued')`,
        [task, dept, roles[0], b.id],
      )
      assert.equal((await list(b.id, dep)).status, 200)
      await refuse(await list(b.id, mine), 404, 'NOT_FOUND')
      await q.query(`update task set owner=$2 where id=$1`, [task, mine.id])
      assert.equal((await list(b.id, mine)).status, 200)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from audit_event where action=$1 and actor=any($2)', ['request_cancel', made])
      await run('delete from task where request=any($1)', [L.requests])
      await run('delete from representative where id=any($1)', [L.reps])
      await run('delete from appointment where request=any($1)', [L.requests])
      await run(
        'delete from audit_event where target in (select id from request where vehicle=any($1))',
        [L.vehicles],
      )
      await run('delete from triage where request in (select id from request where vehicle=any($1))', [
        L.vehicles,
      ])
      await run(
        'delete from request_item where request in (select id from request where vehicle=any($1))',
        [L.vehicles],
      )
      await run('delete from representative where id=any($1)', [L.reps])
      await run('delete from ownership where id=any($1)', [L.owns])
      await run('delete from dedup where key=any($1)', [keys])
      await run('delete from quotation where id=any($1)', [L.quotes])
      await run('delete from qc_report where id=any($1)', [L.qcs])
      await run('delete from submission where id=any($1)', [L.subs])
      await run('delete from work_order where id=any($1)', [L.works])
      await run('delete from request_item where id=any($1)', [L.items])
      await run('delete from submission where id=any($1)', [L.subs])
      await run('delete from department where id=$1', [deptB])
      await run('delete from job where id=any($1)', [L.jobs])
      await run('delete from custody where id=any($1)', [L.custody])
      await run('delete from request where vehicle=any($1)', [L.vehicles])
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
  },
)
