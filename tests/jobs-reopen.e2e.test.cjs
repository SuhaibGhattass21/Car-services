require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'jobs reopen: a closed job reopens with an applied authorization',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'jo' + randomBytes(4).toString('hex'),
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
        exceptions: [],
        surveys: [],
        windows: [],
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
      const g = (scope) => [['post_jobs_id_reopen', scope]]
      const ops = await account('staff', deptA, g('organization')),
        fin = await account('staff', deptB, g('organization')),
        tech = await account('staff', deptB, g('own')),
        coord = await account('staff', deptA, g('own')),
        nobody = await account('staff', deptA),
        cust = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/jobs'
      const reopen = (id, u, body, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url}/${id}/reopen`, {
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
      const closedJob = async (o = {}) => {
        const j = await job({ state: 'closed', coordinator: o.coordinator })
        await q.query(`update job set closed_at=now()-interval '1 hour' where id=$1`, [j.id])
        return j
      }
      const row = async (id) => (await q.query('select * from job where id=$1', [id])).rows[0]
      const exception = async (j, o = {}) => {
        const id = randomUUID()
        L.exceptions.push(id)
        const version = (await row(j.id)).version
        await q.query(
          `insert into exception_record(id,target_type,target,revision,action,requester,reason,state) values($1,$2,$3,$4,$5,$6,'Customer disputes the repair',$7)`,
          [
            id,
            o.type ?? 'job',
            o.target ?? j.id,
            o.revision ?? version,
            o.action ?? 'reopen',
            ops.id,
            o.state ?? 'applied',
          ],
        )
        return id
      }
      const a = await closedJob()
      const ex = await exception(a)

      // Access and validation.
      assert.equal((await reopen(a.id, null, { exception_id: ex })).status, 401)
      for (const u of [cust, nobody])
        assert.equal((await reopen(a.id, u, { exception_id: ex })).status, 403)
      assert.equal((await reopen(a.id, ops, { exception_id: ex }, { nokey: true })).status, 400)
      assert.equal((await reopen('nope', ops, { exception_id: ex })).status, 400)
      for (const b of [
        undefined,
        {},
        { exception_id: 'x' },
        { exception_id: ex, extra: 1 },
        { exception_id: 5 },
      ])
        assert.equal((await reopen(a.id, ops, b)).status, 400, JSON.stringify(b))
      await refuse(await reopen(randomUUID(), ops, { exception_id: ex }), 404, 'NOT_FOUND')
      await refuse(await reopen(a.id, tech, { exception_id: ex }), 404, 'NOT_FOUND')

      // The authorization must be for this job, applied and current.
      await refuse(await reopen(a.id, ops, { exception_id: randomUUID() }), 422, 'EXCEPTION_NOT_FOUND')
      const other = await closedJob()
      await refuse(
        await reopen(a.id, ops, { exception_id: await exception(other) }),
        422,
        'EXCEPTION_MISMATCH',
      )
      await refuse(
        await reopen(a.id, ops, { exception_id: await exception(a, { action: 'refund' }) }),
        422,
        'EXCEPTION_MISMATCH',
      )
      await refuse(
        await reopen(a.id, ops, { exception_id: await exception(a, { type: 'task' }) }),
        422,
        'EXCEPTION_MISMATCH',
      )
      for (const state of ['pending', 'approved', 'rejected'])
        await refuse(
          await reopen(a.id, ops, { exception_id: await exception(a, { state }) }),
          422,
          'EXCEPTION_NOT_APPLIED',
        )
      await refuse(
        await reopen(a.id, ops, { exception_id: await exception(a, { revision: 99 }) }),
        409,
        'STALE_REVISION',
      )
      for (const state of ['active', 'released', 'terminated'])
        await refuse(
          await reopen((await job({ state })).id, ops, { exception_id: ex }),
          409,
          'NOT_CLOSED',
        )
      assert.equal((await row(a.id)).state, 'closed', 'refusals change nothing')

      // Reopening, with the closing snapshot kept.
      const before = await row(a.id)
      const closedAt = before.closed_at
      const sv = randomUUID(),
        cw = randomUUID()
      L.surveys.push(sv)
      L.windows.push(cw)
      await q.query(`insert into survey(id,job,invited) values($1,$2,now())`, [sv, a.id])
      await q.query(
        `insert into callback_window(id,job,begins,ends,trigger) values($1,$2,now(),now()+interval '14 days','closure')`,
        [cw, a.id],
      )
      const key = randomUUID()
      const ok = await reopen(a.id, ops, { exception_id: ex }, { key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual(
        [receipt.id, receipt.version, receipt.state, receipt.related],
        [a.id, before.version + 1, 'active', [ex]],
      )
      assert.equal(ok.headers.get('etag'), `"${before.version + 1}"`)
      const after = await row(a.id)
      assert.deepEqual([after.state, after.closed_at], ['active', null])
      const audit = (
        await q.query(`select * from audit_event where target=$1 and action='job_reopen'`, [a.id])
      ).rows
      assert.equal(audit.length, 1)
      assert.deepEqual(
        [
          audit[0].before_data.state,
          new Date(audit[0].before_data.closed_at).getTime(),
          audit[0].before_data.version,
          audit[0].after_data.exception,
          audit[0].actor,
        ],
        ['closed', closedAt.getTime(), before.version, ex, ops.p],
      )
      assert.equal((await q.query('select count(*)::int n from survey where id=$1', [sv])).rows[0].n, 1)
      assert.equal(
        (await q.query('select trigger from callback_window where id=$1', [cw])).rows[0].trigger,
        'closure',
      )
      assert.deepEqual(
        await (await reopen(a.id, ops, { exception_id: ex }, { key })).json(),
        receipt,
        'replay',
      )
      await refuse(
        await reopen(a.id, ops, { exception_id: await exception(a) }, { key }),
        409,
        'IDEMPOTENCY_CONFLICT',
      )

      // One authorization, one reopening: after closing again the same record is spent.
      await q.query(`update job set state='closed',closed_at=now(),version=version+1 where id=$1`, [
        a.id,
      ])
      await refuse(await reopen(a.id, ops, { exception_id: ex }), 409, 'EXCEPTION_USED')
      // Reach: a coordinator may reopen their own job.
      const own = await closedJob({ coordinator: coord.id })
      assert.equal((await reopen(own.id, coord, { exception_id: await exception(own) })).status, 200)
      void work
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from audit_event where target=any($1)', [[...L.jobs]])
      await run('delete from callback_window where id=any($1)', [L.windows])
      await run('delete from survey where id=any($1)', [L.surveys])
      await run('delete from exception_record where id=any($1)', [L.exceptions])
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
