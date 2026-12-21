require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'job holds: staff read blockers and the owning department clears them',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'jh' + randomBytes(4).toString('hex'),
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
        tasks: [],
      }
    let app
    const account = async (kind, dept, grants = []) => {
      const p = randomUUID(),
        token = randomBytes(32).toString('base64url'),
        staff = randomUUID()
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
          [staff, p],
        )
      else {
        await q.query(
          `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
          [staff, p, 'E' + p.slice(0, 8), dept],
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
            [randomUUID(), staff, r],
          )
        }
      }
      await q.query(
        `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
        [randomUUID(), p, tokenHash(token)],
      )
      return { p, token, staff }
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
      const both = (scope) => [
        ['get_job_holds', scope],
        ['get_job_holds_id', scope],
        ['post_job_holds_id_clear', scope],
      ]
      const ops = await account('staff', deptB, both('organization')),
        finA = await account('staff', deptA, both('department')),
        finB = await account('staff', deptB, both('department')),
        mine = await account('staff', deptB, both('own')),
        reader = await account('staff', deptA, [
          ['get_job_holds', 'department'],
          ['get_job_holds_id', 'department'],
        ]),
        nobody = await account('staff', deptA),
        cust = await account('customer', deptA)
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/job-holds'
      const get = (path, u) =>
        fetch(url + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
      const clear = (id, u, body, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url}/${id}/clear`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.nokey ? {} : { 'idempotency-key': key }),
            ...(o.match === null ? {} : { 'if-match': `"${o.match ?? 1}"` }),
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
      const request = async (state = 'confirmed') => {
        const id = randomUUID()
        L.requests.push(id)
        await q.query(
          `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup',$4)`,
          [id, 'R' + id.slice(0, 12), vehicle, state],
        )
        return id
      }
      const job = async (req, state = 'active') => {
        const id = randomUUID()
        L.jobs.push(id)
        await q.query(
          `insert into job(id,ref,request,vehicle,coordinator,state,closed_at) values($1,$2,$3,$4,$5,$6,$7)`,
          [
            id,
            'J' + id.slice(0, 12),
            req,
            vehicle,
            ops.staff,
            state,
            state === 'closed' ? new Date() : null,
          ],
        )
        return id
      }
      const work = async (req, jobId, state = 'in_progress') => {
        const item = randomUUID(),
          id = randomUUID()
        L.items.push(item)
        L.works.push(id)
        await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [item, req, svc])
        await q.query(`insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,'s',$5)`, [
          id,
          'W' + id.slice(0, 12),
          jobId,
          item,
          state,
        ])
        return id
      }
      const hold = async (o) => {
        const id = randomUUID()
        L.holds.push(id)
        await q.query(
          `insert into job_hold(id,request,job,work,department,reason,next_action,opened) values($1,$2,$3,$4,$5,'Parts late','Chase supplier',now())`,
          [id, o.request, o.job ?? null, o.work ?? null, o.department ?? deptA],
        )
        return id
      }
      const r1 = await request(),
        r2 = await request(),
        rDone = await request('cancelled')
      const j1 = await job(r1),
        jClosed = await job(r2, 'closed'),
        jDone = await job(rDone)
      const w1 = await work(r1, j1)
      const h1 = await hold({ request: r1, job: j1, work: w1 }),
        h2 = await hold({ request: r2, department: deptB }),
        hClosed = await hold({ request: r2, job: jClosed, department: deptB }),
        hCancelled = await hold({ request: rDone, job: jDone })

      // Access and validation.
      assert.equal((await get('')).status, 401)
      for (const u of [cust, nobody]) {
        assert.equal((await get('', u)).status, 403)
        assert.equal((await get('/' + h1, u)).status, 403)
        assert.equal((await clear(h1, u, { evidence: 'x' })).status, 403)
      }
      assert.equal((await get('/nope', ops)).status, 400)
      assert.equal((await get('/' + randomUUID(), ops)).status, 404)
      for (const bad of ['?limit=0', '?request=nope', '?department=nope', '?cursor=zz', '?unknown=1'])
        assert.equal((await get(bad, ops)).status, 400, bad)

      // Reads.
      const one = await get('/' + h1, ops)
      assert.equal(one.status, 200)
      assert.equal(one.headers.get('etag'), '"1"')
      const rec = await one.json()
      assert.deepEqual(
        [
          rec.id,
          rec.request,
          rec.job,
          rec.work,
          rec.department,
          rec.reason,
          rec.next_action,
          rec.cleared,
          rec.cleared_by,
        ],
        [h1, r1, j1, w1, deptA, 'Parts late', 'Chase supplier', undefined, undefined],
      )
      assert.ok(rec.opened)
      assert.equal((await (await get('/' + h2, ops)).json()).job, undefined)
      const ids = async (qs, u = ops) => (await (await get(qs, u)).json()).items.map((i) => i.id).sort()
      assert.deepEqual(await ids('?request=' + r1), [h1])
      assert.deepEqual(await ids(`?request=${r2}`), [h2, hClosed].sort())
      assert.deepEqual(await ids('?job=' + j1), [h1])
      assert.deepEqual(await ids('?work=' + w1), [h1])
      assert.deepEqual(await ids(`?department=${deptB}&request=${r2}`), [h2, hClosed].sort())
      assert.deepEqual(await ids('?cleared_by=' + finA.staff), [])
      const p1 = await (await get('?limit=1&request=' + r2, ops)).json()
      assert.ok(p1.next_cursor)
      const p2 = await (
        await get(`?limit=1&request=${r2}&cursor=${encodeURIComponent(p1.next_cursor)}`, ops)
      ).json()
      assert.deepEqual([...p1.items, ...p2.items].map((i) => i.id).sort(), [h2, hClosed].sort())
      assert.equal(
        (await get(`?limit=1&request=${r1}&cursor=${encodeURIComponent(p1.next_cursor)}`, ops)).status,
        400,
      )
      // Reach: a department sees the holds it owns, and holds on work its tasks cover.
      assert.deepEqual(await ids('?request=' + r1, finA), [h1])
      assert.deepEqual(await ids('?request=' + r2, finA), [])
      assert.deepEqual(await ids('?request=' + r2, finB), [h2, hClosed].sort())
      assert.equal((await get('/' + h2, finA)).status, 404)
      assert.deepEqual(await ids('?request=' + r2, mine), [], 'own scope needs a task')
      const role = randomUUID()
      roles.push(role)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [role, 'tk' + tag])
      const task = randomUUID()
      L.tasks.push(task)
      await q.query(
        `insert into task(id,department,role,work,kind,target_type,target,owner,state) values($1,$2,$3,$4,'k','t',$5,$6,'claimed')`,
        [task, deptB, role, w1, randomUUID(), mine.staff],
      )
      assert.deepEqual(await ids('?request=' + r1, mine), [h1])
      assert.deepEqual(await ids('?request=' + r2, mine), [])

      // Clearing.
      const ev = { evidence: 'Supplier confirmed delivery' }
      assert.equal((await clear(h1, null, ev)).status, 401)
      assert.equal((await clear(h1, finA, ev, { nokey: true })).status, 400)
      assert.equal((await clear(h1, finA, ev, { match: null })).status, 400)
      assert.equal((await clear('nope', finA, ev)).status, 400)
      for (const b of [undefined, {}, { evidence: ' ' }, { evidence: 'x', extra: 1 }, { evidence: 5 }])
        assert.equal((await clear(h1, finA, b)).status, 400, JSON.stringify(b))
      await refuse(await clear(randomUUID(), finA, ev), 404, 'NOT_FOUND')
      await refuse(await clear(h2, finA, ev), 404, 'NOT_FOUND')
      await refuse(await clear(h1, finA, ev, { match: 7 }), 412, 'STALE_VERSION')
      // Reaching a hold is not owning it.
      await refuse(await clear(h1, ops, ev), 403, 'NOT_OWNING_DEPARTMENT')
      await refuse(await clear(h1, mine, ev), 403, 'NOT_OWNING_DEPARTMENT')
      assert.equal(
        (await q.query('select cleared from job_hold where id=$1', [h1])).rows[0].cleared,
        null,
      )
      // The job or request must still be open.
      await refuse(await clear(hClosed, ops, ev), 409, 'WORK_CLOSED')
      const key = randomUUID()
      const ok = await clear(h1, finA, ev, { key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual(
        [receipt.id, receipt.version, receipt.state, receipt.related],
        [h1, 2, 'cleared', [r1]],
      )
      assert.equal(ok.headers.get('etag'), '"2"')
      const row = (await q.query('select * from job_hold where id=$1', [h1])).rows[0]
      assert.deepEqual([row.cleared_by, row.cleared !== null, row.version], [finA.staff, true, 2])
      assert.deepEqual(await (await clear(h1, finA, ev, { key })).json(), receipt, 'replay')
      await refuse(await clear(h1, finA, { evidence: 'other' }, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      await refuse(await clear(h1, finA, ev, { match: 2 }), 409, 'ALREADY_CLEARED')
      assert.deepEqual(await ids('?cleared_by=' + finA.staff), [h1])
      const audit = (
        await q.query(
          `select actor,after_data from audit_event where target=$1 and action='job_hold_clear'`,
          [h1],
        )
      ).rows
      assert.deepEqual(
        [audit.length, audit[0].actor, audit[0].after_data.evidence],
        [1, finA.p, ev.evidence],
      )
      // Holds on closed work cannot be cleared as if the work were live.
      const h3 = await hold({ request: r2, job: jClosed, department: deptB })
      await refuse(await clear(h3, finB, ev), 409, 'WORK_CLOSED')
      await refuse(await clear(hCancelled, finA, ev), 409, 'WORK_CLOSED')
      assert.equal(
        (await q.query('select cleared from job_hold where id=any($1)', [[h3, hCancelled]])).rows.every(
          (r) => r.cleared === null,
        ),
        true,
      )
      void reader
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from audit_event where target=any($1)', [L.holds])
      await run('delete from job_hold where id=any($1)', [L.holds])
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
