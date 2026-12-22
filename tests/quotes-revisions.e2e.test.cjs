require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'quote revisions: the quotation history of a job without its costs',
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
    const quotes = []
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
      const fin = await account('staff', [['get_jobs_id_quote_revisions', 'organization']]),
        ops = await account('staff', [['get_jobs_id_quote_revisions', 'organization']]),
        tech = await account('staff', [['get_jobs_id_quote_revisions', 'assigned']]),
        nobody = await account('staff'),
        owner = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/requests'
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
      const when = (mins) => new Date(Date.now() - mins * 60000).toISOString()
      const g = (r) => r.json()
      const quote = async (j, o = {}) => {
        const id = randomUUID()
        quotes.push(id)
        await q.query(
          `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state)
 values($1,$2,$3,$4,$5,$6,$7,'secret terms','EGP',700000,1000,0.1,500,90000,2000,1250000,300000,$8)`,
          [
            id,
            j.id,
            o.ref ?? 'Q' + id.slice(0, 12),
            o.revision ?? 1,
            o.kind ?? 'repair',
            policy,
            o.expires ?? new Date(Date.now() + 86400000).toISOString(),
            o.state ?? 'draft',
          ],
        )
        return id
      }
      const jA = await job({ coordinator: tech.id }),
        jB = await job({ coordinator: nobody.id }),
        jEmpty = await job({ coordinator: tech.id })
      const refA = 'QA' + tag
      const q1 = await quote(jA, { ref: refA, revision: 1, state: 'invalidated' }),
        q2 = await quote(jA, { ref: refA, revision: 2, state: 'review' }),
        q3 = await quote(jA, { ref: refA, revision: 3, state: 'published', kind: 'addon' }),
        q4 = await quote(jA, { state: 'accepted', kind: 'transport', revision: 1 }),
        q5 = await quote(jA, { state: 'expired', kind: 'substitution', revision: 1 }),
        qB = await quote(jB, { state: 'draft' })
      const ids = async (path, u = fin) => (await g(await get(path, u))).items.map((i) => i.id)
      const all = await g(await get(`/${jA.id}/quote-revisions`, fin))
      assert.deepEqual(all.items.map((i) => i.id).sort(), [q1, q2, q3, q4, q5].sort())
      assert.equal(all.next_cursor, undefined)
      const one = all.items.find((i) => i.id === q3)
      assert.deepEqual(Object.keys(one).sort(), ['expires', 'id', 'kind', 'ref', 'revision', 'state'])
      assert.deepEqual([one.ref, one.revision, one.kind, one.state], [refA, 3, 'addon', 'published'])
      assert.equal(typeof one.revision, 'number')
      assert.ok(!isNaN(Date.parse(one.expires)))
      assert.deepEqual(
        all.items
          .filter((i) => i.ref === refA)
          .map((i) => [i.revision, i.state])
          .sort(),
        [
          [1, 'invalidated'],
          [2, 'review'],
          [3, 'published'],
        ],
      )
      // No money, terms or policy leaves with a revision, whatever the state.
      const text = JSON.stringify(all)
      // Numbers could collide with digits inside ids or timestamps, so the shape is checked instead.
      for (const it of all.items)
        assert.deepEqual(Object.keys(it).sort(), ['expires', 'id', 'kind', 'ref', 'revision', 'state'])
      for (const secret of ['secret terms', 'policy', 'total', 'deposit', 'cost'])
        assert.ok(!text.includes(secret), secret)
      assert.deepEqual(await ids(`/${jB.id}/quote-revisions`), [qB])
      assert.deepEqual(await ids(`/${jEmpty.id}/quote-revisions`), [])
      // The same list is open to everyone who follows quotes, within their reach.
      for (const u of [ops, tech])
        assert.deepEqual((await ids(`/${jA.id}/quote-revisions`, u)).sort(), [q1, q2, q3, q4, q5].sort())
      await refuse2(await get(`/${jB.id}/quote-revisions`, tech), 404, 'NOT_FOUND')
      assert.deepEqual(await ids(`/${jB.id}/quote-revisions`, ops), [qB])
      await refuse2(await get(`/${randomUUID()}/quote-revisions`, fin), 404, 'NOT_FOUND')
      assert.equal((await get(`/${jA.id}/quote-revisions`)).status, 401)
      for (const u of [nobody, owner])
        assert.equal((await get(`/${jA.id}/quote-revisions`, u)).status, 403)
      assert.equal((await get('/nope/quote-revisions', fin)).status, 400)
      for (const qs of ['?foo=1', '?limit=0', '?limit=101', '?updated_after=x', '?cursor=zz'])
        assert.equal((await get(`/${jA.id}/quote-revisions${qs}`, fin)).status, 400, qs)
      // Paging, a window, and a cursor bound to its job.
      const seen = []
      let cursor = ''
      for (let n = 0; n < 8; n++) {
        const page = await g(await get(`/${jA.id}/quote-revisions?limit=2${cursor}`, fin))
        seen.push(...page.items.map((i) => i.id))
        if (!page.next_cursor) break
        cursor = `&cursor=${encodeURIComponent(page.next_cursor)}`
      }
      assert.deepEqual([...seen].sort(), [q1, q2, q3, q4, q5].sort())
      assert.equal(new Set(seen).size, 5)
      const p1 = await g(await get(`/${jA.id}/quote-revisions?limit=1`, fin))
      assert.equal(
        (
          await get(
            `/${jB.id}/quote-revisions?limit=1&cursor=${encodeURIComponent(p1.next_cursor)}`,
            fin,
          )
        ).status,
        400,
      )
      await q.query(`update quotation set updated_at=now()-interval '2 hours' where id=any($1)`, [
        [q1, q2],
      ])
      const since = encodeURIComponent(new Date(Date.now() - 3600000).toISOString())
      assert.deepEqual(
        (await ids(`/${jA.id}/quote-revisions?updated_after=${since}`)).sort(),
        [q3, q4, q5].sort(),
      )
      // A state change shows at once.
      await q.query(`update quotation set state='approved' where id=$1`, [q2])
      assert.equal(
        (await g(await get(`/${jA.id}/quote-revisions`, fin))).items.find((i) => i.id === q2).state,
        'approved',
      )
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const run0 = (sql, p) => q.query(sql, p).catch(() => {})
      await run0('delete from quotation where id=any($1)', [quotes])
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
