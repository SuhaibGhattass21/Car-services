require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'appointments: Operations confirms, completes and reschedules visits',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'ap' + randomBytes(4).toString('hex'),
      base = randomUUID(),
      other = randomUUID(),
      made = [],
      keys = [],
      roles = [],
      L = {
        lookups: [],
        vehicles: [],
        requests: [],
        jobs: [],
        custody: [],
        appts: [],
        tasks: [],
        shifts: [],
        leaves: [],
      }
    let app
    const hour = 3600_000,
      at = (h) => new Date(Date.now() + h * hour).toISOString()
    const account = async (kind, dept, grants = []) => {
      const p = randomUUID(),
        token = randomBytes(32).toString('base64url'),
        customer = randomUUID(),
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
          [customer, p],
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
      return { p, token, staff, customer }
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
      for (const d of [base, other])
        await q.query(
          `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
          [d, d.slice(0, 8) + tag],
        )
      const ops = [
        'get_appointments',
        'get_appointments_id',
        'post_appointments_id_confirm',
        'post_appointments_id_complete',
        'post_appointments_id_reschedule',
      ]
      const ops1 = await account(
        'staff',
        base,
        ops.map((o) => [o, 'organization']),
      )
      const cs = await account('staff', base, [
        ['get_appointments', 'department'],
        ['get_appointments_id', 'department'],
      ])
      const csOther = await account('staff', other, [
        ['get_appointments', 'department'],
        ['get_appointments_id', 'department'],
      ])
      const nobody = await account('staff', base)
      const worker = await account('staff', base)
      const worker2 = await account('staff', base)
      const idle = await account('staff', base)
      const cust = await account('customer'),
        cust2 = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1'
      const get = (path, u) =>
        fetch(url + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
      const post = (id, op, u, body, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(`${url}/appointments/${id}/${op}`, {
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
        model = await lookup('model', make)
      const vehicleId = randomUUID()
      L.vehicles.push(vehicleId)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
        [vehicleId, make, model, tag],
      )
      const request = async (c, state = 'confirmed') => {
        const id = randomUUID()
        L.requests.push(id)
        await q.query(
          `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','pickup',$5)`,
          [id, 'R' + id.slice(0, 12), c.customer, vehicleId, state],
        )
        return id
      }
      const appt = async (req, o = {}) => {
        const id = randomUUID()
        L.appts.push(id)
        await q.query(
          `insert into appointment(id,request,method,requested,confirmed,location,assigned,capacity,state)
 values($1,$2,'pickup',$3,$4,'addr',$5,$6,$7)`,
          [
            id,
            req,
            o.requested ?? at(30),
            o.confirmed ?? null,
            o.assigned ?? null,
            o.capacity ?? 'pending',
            o.state ?? 'requested',
          ],
        )
        return id
      }
      const rA = await request(cust),
        rB = await request(cust2),
        rDone = await request(cust, 'cancelled')

      // Access.
      const a1 = await appt(rA)
      assert.equal((await get('/appointments')).status, 401)
      assert.equal((await get('/appointments', cust)).status, 403)
      assert.equal((await get('/appointments', nobody)).status, 403)
      assert.equal((await get('/appointments/' + a1, cust)).status, 403)
      assert.equal((await get('/appointments/nope', ops1)).status, 400)
      assert.equal((await get('/appointments/' + randomUUID(), ops1)).status, 404)
      assert.equal((await get('/appointments?state=bogus', ops1)).status, 400)
      assert.equal((await get('/appointments?limit=0', ops1)).status, 400)
      assert.equal((await get('/appointments?request=nope', ops1)).status, 400)

      // Reads: Operations see everything, a department only what its tasks reach.
      const a2 = await appt(rB)
      const read = await get('/appointments/' + a1, ops1)
      assert.equal(read.status, 200)
      assert.equal(read.headers.get('etag'), '"1"')
      assert.equal(read.headers.get('cache-control'), 'no-store')
      const rec = await read.json()
      assert.deepEqual(
        [rec.id, rec.request, rec.state, rec.capacity, rec.method, rec.confirmed],
        [a1, rA, 'requested', 'pending', 'pickup', undefined],
      )
      const mine = async (u, q2 = '') =>
        (await (await get('/appointments?' + q2, u)).json()).items.map((i) => i.id)
      assert.deepEqual(await mine(ops1, 'request=' + rA), [a1])
      assert.deepEqual(await mine(ops1, 'state=requested&request=' + rB), [a2])
      assert.deepEqual(await mine(ops1, 'state=completed&request=' + rA), [])
      assert.deepEqual(await mine(cs, 'request=' + rA), [], 'no task, no reach')
      assert.equal((await get('/appointments/' + a1, cs)).status, 404)
      const role = randomUUID()
      roles.push(role)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [role, 'tk' + tag])
      const task = randomUUID()
      L.tasks.push(task)
      await q.query(
        `insert into task(id,department,role,request,kind,target_type,target,state) values($1,$2,$3,$4,'k','t',$5,'queued')`,
        [task, base, role, rA, randomUUID()],
      )
      assert.deepEqual(await mine(cs, 'request=' + rA), [a1])
      assert.equal((await get('/appointments/' + a1, cs)).status, 200)
      assert.deepEqual(await mine(csOther, 'request=' + rA), [])
      assert.deepEqual(await mine(cs, 'request=' + rB), [])
      // Paging with a cursor bound to its filters.
      const a3 = await appt(rA)
      const p1 = await (await get('/appointments?limit=1&request=' + rA, ops1)).json()
      assert.equal(p1.items.length, 1)
      assert.ok(p1.next_cursor)
      const p2 = await (
        await get(
          `/appointments?limit=1&request=${rA}&cursor=${encodeURIComponent(p1.next_cursor)}`,
          ops1,
        )
      ).json()
      assert.deepEqual([...p1.items, ...p2.items].map((i) => i.id).sort(), [a1, a3].sort())
      assert.equal(
        (
          await get(
            `/appointments?limit=1&request=${rB}&cursor=${encodeURIComponent(p1.next_cursor)}`,
            ops1,
          )
        ).status,
        400,
      )

      // Confirm: shape and access.
      const when = at(48)
      assert.equal((await post(a1, 'confirm', null, { confirmed: when })).status, 401)
      assert.equal((await post(a1, 'confirm', cust, { confirmed: when })).status, 403)
      assert.equal((await post(a1, 'confirm', cs, { confirmed: when })).status, 403)
      assert.equal((await post(a1, 'confirm', ops1, { confirmed: when }, { nokey: true })).status, 400)
      assert.equal((await post(a1, 'confirm', ops1, { confirmed: when }, { match: null })).status, 400)
      assert.equal((await post('nope', 'confirm', ops1, { confirmed: when })).status, 400)
      for (const x of [
        undefined,
        {},
        { confirmed: 'x' },
        { confirmed: when, extra: 1 },
        { confirmed: when, assigned: 'nope' },
      ])
        assert.equal((await post(a1, 'confirm', ops1, x)).status, 400, JSON.stringify(x))
      await refuse(await post(randomUUID(), 'confirm', ops1, { confirmed: when }), 404, 'NOT_FOUND')
      await refuse(
        await post(a1, 'confirm', ops1, { confirmed: when }, { match: 7 }),
        412,
        'STALE_VERSION',
      )
      await refuse(await post(a1, 'confirm', ops1, { confirmed: at(-1) }), 422, 'INVALID_TIME')
      await refuse(await post(a1, 'confirm', ops1, { confirmed: at(24 * 400) }), 422, 'INVALID_TIME')
      await refuse(
        await post(a1, 'confirm', ops1, { confirmed: when, assigned: randomUUID() }),
        422,
        'INVALID_ASSIGNEE',
      )
      // Capacity: the person must be on shift, not on leave and not already booked.
      const shift = async (w, from, to) => {
        const id = randomUUID()
        L.shifts.push(id)
        await q.query(`insert into shift(id,staff,starts,ends,state) values($1,$2,$3,$4,'planned')`, [
          id,
          w.staff,
          from,
          to,
        ])
      }
      await refuse(
        await post(a1, 'confirm', ops1, { confirmed: when, assigned: worker.staff }),
        422,
        'NO_CAPACITY',
      )
      await shift(worker, at(40), at(60))
      await shift(worker2, at(40), at(60))
      await shift(idle, at(40), at(60))
      const leave = randomUUID()
      L.leaves.push(leave)
      await q.query(
        `insert into leave_request(id,staff,starts,ends,category,state) values($1,$2,$3,$4,'annual','approved')`,
        [leave, idle.staff, at(47), at(49)],
      )
      await refuse(
        await post(a1, 'confirm', ops1, { confirmed: when, assigned: idle.staff }),
        422,
        'NO_CAPACITY',
      )
      await refuse(
        await post(a1, 'confirm', ops1, { confirmed: at(59.5), assigned: worker.staff }),
        422,
        'NO_CAPACITY',
      )
      const key = randomUUID()
      const ok = await post(a1, 'confirm', ops1, { confirmed: when, assigned: worker.staff }, { key })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const receipt = await ok.json()
      assert.deepEqual([receipt.id, receipt.version, receipt.state], [a1, 2, 'confirmed'])
      assert.equal(ok.headers.get('etag'), '"2"')
      const row = (await q.query('select * from appointment where id=$1', [a1])).rows[0]
      assert.deepEqual(
        [row.state, row.assigned, row.capacity, row.version, row.confirmed.toISOString()],
        ['confirmed', worker.staff, 'available', 2, when],
      )
      assert.deepEqual(
        await (
          await post(a1, 'confirm', ops1, { confirmed: when, assigned: worker.staff }, { key })
        ).json(),
        receipt,
        'replay',
      )
      await refuse(
        await post(a1, 'confirm', ops1, { confirmed: at(49) }, { key }),
        409,
        'IDEMPOTENCY_CONFLICT',
      )
      await refuse(
        await post(a1, 'confirm', ops1, { confirmed: when }, { match: 2 }),
        409,
        'INVALID_STATE',
      )
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where target=$1 and action='appointment_confirm'`,
            [a1],
          )
        ).rows[0].n,
        1,
      )
      // Booked: an overlapping visit for the same person is refused, a different person is fine.
      await refuse(
        await post(a3, 'confirm', ops1, { confirmed: at(48.5), assigned: worker.staff }),
        422,
        'NO_CAPACITY',
      )
      assert.equal(
        (await post(a3, 'confirm', ops1, { confirmed: at(48.5), assigned: worker2.staff })).status,
        200,
      )
      // A closed request cannot be confirmed.
      const aDone = await appt(rDone)
      await refuse(await post(aDone, 'confirm', ops1, { confirmed: when }), 409, 'REQUEST_CLOSED')
      // Without a person, capacity stays for Operations to settle.
      const a4 = await appt(rB)
      assert.equal((await post(a4, 'confirm', ops1, { confirmed: when })).status, 200)

      // Complete.
      const early = await post(a1, 'complete', ops1, undefined, { match: 2 })
      await refuse(early, 422, 'VISIT_NOT_DUE')
      assert.equal((await post(a1, 'complete', ops1, { x: 1 }, { match: 2 })).status, 400)
      assert.equal((await post(a1, 'complete', cust, undefined, { match: 2 })).status, 403)
      const past = await appt(rA, {
        state: 'confirmed',
        confirmed: at(-2),
        requested: at(-2),
        capacity: 'available',
      })
      await refuse(await post(past, 'complete', ops1, undefined, { match: 4 }), 412, 'STALE_VERSION')
      await refuse(await post(a2, 'complete', ops1, undefined), 409, 'INVALID_STATE')
      const done = await post(past, 'complete', ops1, undefined)
      assert.equal(done.status, 200, JSON.stringify(await done.clone().json()))
      assert.deepEqual(
        [
          (await done.json()).state,
          (await q.query('select state from appointment where id=$1', [past])).rows[0].state,
        ],
        ['completed', 'completed'],
      )
      await refuse(await post(past, 'complete', ops1, undefined, { match: 2 }), 409, 'INVALID_STATE')

      // Reschedule.
      const fresh = { requested: at(72), reason: 'Travelling that day' }
      assert.equal((await post(a1, 'reschedule', null, fresh, { match: 2 })).status, 401)
      assert.equal((await post(a1, 'reschedule', nobody, fresh, { match: 2 })).status, 403)
      for (const x of [
        undefined,
        {},
        { requested: fresh.requested },
        { ...fresh, extra: 1 },
        { ...fresh, reason: ' ' },
        { requested: 'x', reason: 'r' },
      ])
        assert.equal(
          (await post(a1, 'reschedule', cust, x, { match: 2 })).status,
          400,
          JSON.stringify(x),
        )
      await refuse(await post(a1, 'reschedule', cust2, fresh, { match: 2 }), 404, 'NOT_FOUND')
      await refuse(await post(a1, 'reschedule', cust, fresh, { match: 9 }), 412, 'STALE_VERSION')
      await refuse(
        await post(a1, 'reschedule', cust, { ...fresh, requested: at(-3) }, { match: 2 }),
        422,
        'INVALID_TIME',
      )
      await refuse(await post(a2, 'reschedule', cust2, fresh), 409, 'INVALID_STATE')
      // A job that has gone out, or a visit about to start, ends self-service.
      const near = await appt(rA, {
        state: 'confirmed',
        confirmed: at(1),
        requested: at(1),
        capacity: 'available',
        assigned: worker.staff,
      })
      await refuse(await post(near, 'reschedule', cust, fresh, { match: 1 }), 409, 'PAST_CUTOFF')
      const j = randomUUID()
      L.jobs.push(j)
      const cu = randomUUID()
      L.custody.push(cu)
      await q.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),'held')`, [
        cu,
        vehicleId,
      ])
      await q.query(
        `insert into job(id,ref,request,vehicle,owner,coordinator,state,custody) values($1,$2,$3,$4,$5,$6,'active',$7)`,
        [j, 'J' + j.slice(0, 12), rB, vehicleId, cust2.customer, ops1.staff, cu],
      )
      const k = await post(a4, 'reschedule', cust2, fresh, { match: 2 })
      const kOut = await k.json()
      // Once the job has custody of the vehicle, self-service is closed.
      assert.deepEqual([k.status, kOut.code], [409, 'PAST_CUTOFF'])
      const rk = randomUUID()
      const own = await post(a1, 'reschedule', cust, fresh, { match: 2, key: rk })
      assert.equal(own.status, 200, JSON.stringify(await own.clone().json()))
      const out = await own.json()
      assert.deepEqual([out.version, out.state], [3, 'rescheduled'])
      const after = (await q.query('select * from appointment where id=$1', [a1])).rows[0]
      assert.deepEqual(
        [
          after.state,
          after.confirmed,
          after.assigned,
          after.capacity,
          after.reason,
          after.requested.toISOString(),
        ],
        ['rescheduled', null, null, 'pending', fresh.reason, fresh.requested],
      )
      assert.deepEqual(
        await (await post(a1, 'reschedule', cust, fresh, { match: 2, key: rk })).json(),
        out,
        'replay',
      )
      // Operations reconfirm it, and staff reschedule even inside the cut-off.
      assert.equal(
        (await post(a1, 'confirm', ops1, { confirmed: fresh.requested }, { match: 3 })).status,
        200,
      )
      const byStaff = await post(near, 'reschedule', ops1, fresh, { match: 1 })
      assert.equal(byStaff.status, 200, JSON.stringify(await byStaff.clone().json()))
      assert.equal(
        (await q.query(`select state from appointment where id=$1`, [near])).rows[0].state,
        'rescheduled',
      )
      assert.equal(
        (
          await q.query(
            `select count(*)::int n from audit_event where target=any($1) and action='appointment_reschedule'`,
            [[a1, near]],
          )
        ).rows[0].n,
        2,
      )
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from audit_event where target=any($1)', [L.appts])
      await run('delete from appointment where id=any($1)', [L.appts])
      await run('delete from task where id=any($1)', [L.tasks])
      await run('delete from job where id=any($1)', [L.jobs])
      await run('delete from custody where id=any($1)', [L.custody])
      await run('delete from request where id=any($1)', [L.requests])
      await run('delete from vehicle where id=any($1)', [L.vehicles])
      await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
      await run('delete from shift where id=any($1)', [L.shifts])
      await run('delete from leave_request where id=any($1)', [L.leaves])
      await run('delete from dedup where key=any($1)', [keys])
      await run('delete from staff_role where role=any($1)', [roles])
      await run('delete from grant_rule where role=any($1)', [roles])
      await run('delete from session_record where actor=any($1)', [made])
      await run('delete from customer where actor=any($1)', [made])
      await run('delete from staff where actor=any($1)', [made])
      await run('delete from principal where id=any($1)', [made])
      await run('delete from role where id=any($1)', [roles])
      await run('delete from department where id=any($1)', [[base, other]])
      await q.end().catch(() => {})
    }
  },
)
