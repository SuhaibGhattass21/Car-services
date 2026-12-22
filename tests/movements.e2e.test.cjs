require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'movements: Procurement reads receipts, issues and returns within the reach of the purchase',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'rp' + randomBytes(4).toString('hex'),
      dept = randomUUID(),
      deptB = randomUUID(),
      policy = randomUUID(),
      made = [],
      assets = [],
      keys = [],
      roles = [],
      providers = [],
      resources = [],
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
    const pids = []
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
      const wk = await account('staff', [
          ['get_movements', 'organization'],
          ['get_movements_id', 'organization'],
        ]),
        lim = await account('staff', [
          ['get_movements', 'assigned'],
          ['get_movements_id', 'assigned'],
        ]),
        dep = await account('staff', [
          ['get_movements', 'department'],
          ['get_movements_id', 'department'],
        ]),
        nobody = await account('staff'),
        cust = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests',
        pbase = url.replace('/requests', '/movements')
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
          [req, 'R' + req.slice(0, 12), o.vehicle ?? vehicle],
        )
        let custody = null
        if (o.custody) {
          custody = randomUUID()
          L.custody.push(custody)
          await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),$3)`, [
            custody,
            o.vehicle ?? vehicle,
            o.custody,
          ])
        }
        await q.query(
          `insert into job(id,ref,request,vehicle,coordinator,custody,state) values($1,$2,$3,$4,$5,$6,$7)`,
          [
            id,
            'J' + id.slice(0, 12),
            req,
            o.vehicle ?? vehicle,
            o.coordinator ?? ops.id,
            custody,
            o.state ?? 'active',
          ],
        )
        return { id, req }
      }
      let plates = 0
      const newVehicle = async () => {
        const id = randomUUID()
        L.vehicles.push(id)
        await q.query(
          `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4||$5)`,
          [id, make, model, tag, ++plates],
        )
        return id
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
      const base = url.replace('/requests', '/jobs')
      const send = (path, b, u, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(base + path, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
            ...(o.match ? { 'if-match': `"${o.match}"` } : {}),
          },
          body: JSON.stringify(b),
        })
      }
      const get = (path, u) =>
        fetch(base + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
      const refuse2 = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const call = (path, u) =>
        fetch(pbase + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
      const g = (r) => r.json()
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [deptB, tag + 'b'],
      )
      const J = await job({ coordinator: lim.id }),
        JB = await job({ coordinator: nobody.id })
      const w1 = await work(J, 'authorized')
      const prov = randomUUID()
      providers.push(prov)
      await q.query(
        `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,'S','supplier',false,'+201000000001','a','[]','[]',true)`,
        [prov],
      )
      const purchase = async (o) => {
        const id = randomUUID(),
          line = randomUUID()
        pids.push(id)
        await q.query(
          `insert into purchase(id,ref,kind,job,department,provider,location,terms,total,revision,state) values($1,$2,$3,$4,$5,$6,'l','t',100,1,'ordered')`,
          [id, 'PO-' + tag + pids.length, o.kind, o.job ?? null, o.department ?? null, prov],
        )
        await q.query(
          `insert into purchase_line(id,purchase,description,qty,unit,cost) values($1,$2,'Pads',10,'set',10)`,
          [line, id],
        )
        return line
      }
      const lJ = await purchase({ kind: 'job', job: J.id }),
        lB = await purchase({ kind: 'job', job: JB.id }),
        lI = await purchase({ kind: 'internal', department: dept }),
        lIB = await purchase({ kind: 'internal', department: deptB })
      const move = async (line, kind, qty, o = {}) => {
        const id = randomUUID()
        await q.query(
          `insert into movement(id,line,work,kind,qty,source,destination,receiver,occurred,reason,original) values($1,$2,$3,$4,$5,'store','bay',$6,now(),$7,$8)`,
          [
            id,
            line,
            o.work ?? null,
            kind,
            qty,
            o.receiver ?? lim.id,
            o.reason ?? null,
            o.original ?? null,
          ],
        )
        return id
      }
      const mRecv = await move(lJ, 'receive', 10),
        mIssue = await move(lJ, 'issue', 2.5, { work: w1, receiver: wk.id }),
        mRet = await move(lJ, 'return', 1, { reason: 'Damaged', original: mRecv }),
        mB = await move(lB, 'receive', 4),
        mI = await move(lI, 'receive', 3),
        mIB = await move(lIB, 'receive', 3)
      const ids = async (qs, u = wk) => (await g(await call(qs, u))).items.map((x) => x.id).sort()
      const all = [mRecv, mIssue, mRet, mB, mI, mIB].sort()

      assert.equal((await call('', null)).status, 401)
      for (const u of [nobody, cust]) assert.equal((await call('', u)).status, 403)
      for (const qs of [
        '?limit=0',
        '?line=x',
        '?work=1',
        '?receiver=z',
        '?original=q',
        '?x=1',
        '?cursor=zz',
      ])
        assert.equal((await call(qs, wk)).status, 400, qs)
      const mine = [mRecv, mIssue, mRet].sort()
      assert.deepEqual(await ids('?line=' + lJ), mine)
      assert.deepEqual(await ids('?work=' + w1), [mIssue])
      assert.deepEqual(await ids('?receiver=' + wk.id), [mIssue])
      assert.deepEqual(await ids('?original=' + mRecv), [mRet])
      assert.deepEqual(await ids(`?line=${lJ}&receiver=${lim.id}`), [mRecv, mRet].sort())
      assert.deepEqual(await ids('?line=' + randomUUID()), [])
      assert.ok(all.every((id) => id))
      // Reach follows the purchase: a job purchase through its job, a company one through its department.
      assert.deepEqual(await ids('?line=' + lJ, lim), mine)
      assert.deepEqual(await ids('?line=' + lB, lim), [])
      assert.deepEqual(await ids('?line=' + lI, lim), [])
      assert.deepEqual(await ids('?line=' + lI, dep), [mI])
      assert.deepEqual(await ids('?line=' + lIB, dep), [])
      assert.deepEqual(await ids('?line=' + lIB, wk), [mIB])
      assert.deepEqual(await ids('?line=' + lJ, dep), [])
      const p1 = await g(await call(`?line=${lJ}&limit=2`, wk))
      assert.ok(p1.next_cursor)
      const p2 = await g(await call(`?line=${lJ}&limit=2&cursor=${p1.next_cursor}`, wk))
      assert.deepEqual([p1.items.length, p2.items.length, p2.next_cursor], [2, 1, undefined])
      assert.equal((await call(`?line=${lB}&cursor=${p1.next_cursor}`, wk)).status, 400)
      const one = await g(await call('/' + mRet, wk))
      assert.deepEqual(
        [
          one.id,
          one.version,
          one.line,
          one.work,
          one.kind,
          one.qty,
          one.source,
          one.destination,
          one.receiver,
          one.reason,
          one.original,
        ],
        [mRet, 1, lJ, undefined, 'return', 1, 'store', 'bay', lim.id, 'Damaged', mRecv],
      )
      assert.ok(one.created_at && one.updated_at && !isNaN(Date.parse(one.occurred)))
      const iss = await g(await call('/' + mIssue, wk))
      assert.deepEqual(
        [iss.work, iss.qty, iss.receiver, iss.reason, iss.original],
        [w1, 2.5, wk.id, undefined, undefined],
      )
      assert.equal((await call('/' + mRet, lim)).status, 200)
      for (const [id, u] of [
        [mB, lim],
        [mI, lim],
        [mIB, dep],
        [mRet, dep],
        [randomUUID(), wk],
      ])
        assert.equal((await call('/' + id, u)).status, 404)
      assert.equal((await call('/nope', wk)).status, 400)
      assert.equal((await call('/' + mRet, null)).status, 401)
      for (const u of [nobody, cust]) assert.equal((await call('/' + mRet, u)).status, 403)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const run0 = (sql, p) => q.query(sql, p).catch(() => {})
      await run0(
        'delete from audit_event where target in (select id from consumption where work=any($1))',
        [L.works],
      )
      await run0(
        'delete from movement where line in (select id from purchase_line where purchase=any($1))',
        [pids],
      )
      await run0('delete from purchase_line where purchase=any($1)', [pids])
      await run0('delete from purchase where id=any($1)', [pids])
      const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
      await run(
        `delete from audit_event where target in (select id from dispatch where job in ${jobs})`,
        [L.vehicles],
      )
      await run('delete from reservation where resource=any($1)', [resources])
      await run('delete from resource where id=any($1)', [resources])
      await run('delete from audit_event where actor=any($1)', [made])
      await run('delete from task where id=any($1)', [L.tasks])
      await run(
        `delete from signature where handover in (select id from handover where job in ${jobs})`,
        [L.vehicles],
      )
      await run('delete from tracking where vehicle=any($1)', [L.vehicles])
      await run('delete from location_authority where vehicle=any($1)', [L.vehicles])
      await run(
        `delete from attachment where target in (select id from handover where job in ${jobs})`,
        [L.vehicles],
      )
      await run(`delete from handover where job in ${jobs}`, [L.vehicles])
      await run('delete from exception_record where reason=$1', ['ex' + tag])
      await run('delete from asset where id=any($1)', [assets])
      await run(`delete from dispatch where job in ${jobs}`, [L.vehicles])
      await run('delete from team_member where staff in (select id from staff where actor=any($1))', [
        made,
      ])
      await run('delete from shift where staff in (select id from staff where actor=any($1))', [made])
      await run('delete from fleet_unit where plate like $1', ['pl%' + tag + 'n%'])
      await run('delete from team where name like $1', ['tm' + tag + '%'])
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
      await run('delete from district where code like $1', ['dc' + tag + '%'])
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
      await run('delete from provider where id=any($1)', [providers])
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
    }
  },
)
