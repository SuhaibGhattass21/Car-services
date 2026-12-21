require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')
const { normalizePlate } = require('../dist/modules/customers/domain/rules/vehicle.rules')

test(
  'vehicles: one per plate, owner-guarded edits, review on duplicates, atomic transfer',
  { timeout: 150000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'vh' + randomBytes(4).toString('hex'),
      base = randomUUID(),
      other = randomUUID(),
      made = [],
      keys = [],
      roles = [],
      lookups = [],
      assets = [],
      L = { requests: [], jobs: [], tasks: [] }
    let app
    const role = async (name, grants) => {
      const id = randomUUID()
      roles.push(id)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        id,
        `${name}-${tag}`,
      ])
      for (const [op, scope] of grants)
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
          [randomUUID(), id, op, scope],
        )
      return id
    }
    const account = async (name, o = {}) => {
      const { kind = 'staff', r = null, dept = base } = o
      const p = randomUUID(),
        token = randomBytes(32).toString('base64url'),
        staff = randomUUID(),
        customer = randomUUID()
      made.push(p)
      await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
        p,
        kind,
        kind === 'customer' ? null : `${name}-${tag}`,
        kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
      ])
      if (kind === 'customer')
        await q.query(
          `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
          [customer, p],
        )
      else
        await q.query(
          `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
          [staff, p, 'E' + name + tag, dept],
        )
      if (r)
        await q.query(
          `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
          [randomUUID(), staff, r],
        )
      await q.query(
        `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
        [randomUUID(), p, tokenHash(token)],
      )
      return { p, token, staff, customer }
    }
    const lookup = async (family, parent = null, active = true) => {
      const id = randomUUID()
      lookups.push(id)
      await q.query(
        `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,'x','x',$5)`,
        [id, family, 'c' + id.slice(0, 8), parent, active],
      )
      return id
    }
    const asset = async (state = 'clean') => {
      const id = randomUUID()
      assets.push(id)
      await q.query(
        `insert into asset(id,object_key,media_type,bytes,checksum,state) values($1,$2,'image/jpeg',10,'c',$3)`,
        [id, 'k/' + id, state],
      )
      return id
    }
    try {
      // Plate matching ignores case, spacing, separators and digit style, and keeps the display text apart.
      assert.equal(normalizePlate(' abc-١٢٣ '), 'ABC123')
      assert.equal(normalizePlate('أ ب ج 123'), 'أبج123')
      assert.throws(() => normalizePlate('A'))
      assert.throws(() => normalizePlate('AB#12'))

      await q.connect()
      for (const [id, c] of [
        [base, 'a'],
        [other, 'b'],
      ])
        await q.query(
          `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
          [id, tag + c],
        )
      const rCs = await role('cs', [
        ['get_vehicles', 'organization'],
        ['get_vehicles_id', 'organization'],
        ['post_vehicles', 'organization'],
        ['patch_vehicles_id', 'organization'],
      ])
      const rTech = await role('tech', [
        ['get_vehicles', 'assigned'],
        ['get_vehicles_id', 'assigned'],
        ['patch_vehicles_id', 'assigned'],
        ['get_vehicles_id_technical', 'assigned'],
      ])
      const rMate = await role('mate', [
        ['get_vehicles_id', 'department'],
        ['get_vehicles_id_technical', 'department'],
      ])
      const rSa = await role('sa', [
        ['post_vehicles_id_transfer', 'organization'],
        ['get_vehicles_id_technical', 'organization'],
      ])
      const cs = await account('cs', { r: rCs }),
        tech = await account('tech', { r: rTech }),
        mate = await account('mate', { r: rMate }),
        far = await account('far', { r: rTech, dept: other }),
        sa = await account('sa', { r: rSa }),
        nobody = await account('nobody'),
        cA = await account('ca', { kind: 'customer' }),
        cB = await account('cb', { kind: 'customer' }),
        cC = await account('cc', { kind: 'customer' })
      const mk1 = await lookup('make'),
        mk2 = await lookup('make'),
        md1 = await lookup('model', mk1),
        md2 = await lookup('model', mk2),
        mdOff = await lookup('model', mk1, false),
        col = await lookup('color'),
        colOff = await lookup('color', null, false)
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const root = (await app.getUrl()) + '/api/v1/vehicles'
      const call = (path, method, u, body, o = {}) => {
        if (o.key) keys.push(o.key)
        return fetch(root + path, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(u ? { authorization: 'Bearer ' + u.token } : {}),
            ...(o.key ? { 'idempotency-key': o.key } : {}),
            ...(o.match !== undefined ? { 'if-match': `"${o.match}"` } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      }
      const refuse = async (r, status, code) => {
        const b = await r.json()
        assert.deepEqual([r.status, b.code], [status, code], JSON.stringify(b))
      }
      const plate = (n) => `P ${n}-${tag.slice(2)}`
      const body = (n, o = {}) => ({
        make: mk1,
        model: md1,
        model_year: 2020,
        plate: plate(n),
        declaration: true,
        ...o,
      })
      const reg = (u, b, key = randomUUID()) => call('', 'POST', u, b, { key })

      // Access and validation.
      assert.equal((await call('', 'GET')).status, 401)
      assert.equal((await reg(null, body(1))).status, 401)
      assert.equal((await reg(nobody, body(1))).status, 403)
      for (const u of [cA, nobody])
        assert.equal((await call('', 'GET', u)).status, 403, 'customers read through their own routes')
      const yr = new Date().getUTCFullYear()
      for (const bad of [
        null,
        {},
        body(1, { extra: 1 }),
        body(1, { plate: 'A' }),
        body(1, { plate: 'AB#1' }),
        body(1, { model_year: 1900 }),
        body(1, { model_year: yr + 2 }),
        body(1, { vin: 'SHORT' }),
        body(1, { vin: 'I'.repeat(17) }),
        body(1, { mileage: -1 }),
        body(1, { mileage: 1.5 }),
        body(1, { declaration: 'yes' }),
        body(1, { make: 'x' }),
        body(1, { customer_id: 'x' }),
      ])
        assert.equal((await reg(cA, bad)).status, 400, JSON.stringify(bad))
      assert.equal((await call('', 'POST', cA, body(1))).status, 400, 'key required')
      await refuse(await reg(cA, body(1, { declaration: false })), 422, 'DECLARATION_REQUIRED')
      for (const bad of [
        body(1, { make: mk2 }),
        body(1, { model: md2 }),
        body(1, { model: mdOff }),
        body(1, { color: colOff }),
        body(1, { make: randomUUID() }),
        body(1, { model: mk1 }),
      ])
        await refuse(await reg(cA, bad), 422, 'INVALID_REFERENCE')
      await refuse(await reg(cA, body(1, { customer_id: cB.customer })), 403, 'ROLE_DENIED')
      await refuse(await reg(cs, body(1)), 422, 'CUSTOMER_REQUIRED')
      await refuse(await reg(cs, body(1, { customer_id: randomUUID() })), 422, 'UNKNOWN_CUSTOMER')

      // Register: the vehicle and a declared (unverified) ownership, atomically.
      const k = randomUUID()
      const r1 = await reg(cA, body(1, { vin: 'wvwzzz1jzxw000001', mileage: 1000, color: col }), k)
      assert.equal(r1.status, 200)
      const v1 = await r1.json()
      assert.deepEqual([v1.version, v1.state], [1, 'registered'])
      assert.equal(v1.related.length, 1)
      const row = (
        await q.query('select plate,normalized_plate,vin,mileage from vehicle where id=$1', [v1.id])
      ).rows[0]
      assert.deepEqual(
        [row.plate, row.normalized_plate, row.vin, row.mileage],
        [plate(1), normalizePlate(plate(1)), 'WVWZZZ1JZXW000001', 1000],
      )
      const own = (
        await q.query('select customer,ends,verified_by,consent from ownership where vehicle=$1', [
          v1.id,
        ])
      ).rows
      assert.deepEqual(own, [{ customer: cA.customer, ends: null, verified_by: null, consent: null }])
      assert.deepEqual(
        await (
          await reg(cA, body(1, { vin: 'wvwzzz1jzxw000001', mileage: 1000, color: col }), k)
        ).json(),
        v1,
        'replay',
      )
      assert.equal((await reg(cA, body(2), k)).status, 409, 'same key other content')
      // The same owner registering again, in any spelling, gets the same vehicle back.
      const dup = await (await reg(cA, body(1, { plate: ' p1-' + tag.slice(2) + ' ' }))).json()
      assert.deepEqual(
        [dup.id, dup.state],
        [v1.id, 'duplicate'].slice(0, 2).map((x, i) => (i ? 'duplicate' : v1.id)),
      )
      // Someone else's claim is a review case and says nothing about the holder.
      const rv = await reg(cB, body(1, { plate: plate(1).toLowerCase() }))
      await refuse(rv, 409, 'OWNERSHIP_REVIEW')
      const claim = (
        await q.query(
          `select actor,after_data from audit_event where action='vehicle_duplicate_claim' AND target=$1`,
          [v1.id],
        )
      ).rows
      assert.deepEqual([claim.length, claim[0].actor], [1, cB.p])
      assert.equal(
        (
          await q.query('select count(*)::int c from vehicle where normalized_plate=$1', [
            normalizePlate(plate(1)),
          ])
        ).rows[0].c,
        1,
      )
      assert.equal(
        (await q.query('select count(*)::int c from ownership where vehicle=$1', [v1.id])).rows[0].c,
        1,
        'no second owner',
      )
      // Staff register on behalf of a customer.
      const v2 = await (await reg(cs, body(2, { customer_id: cC.customer }))).json()
      assert.equal(
        (await q.query('select customer from ownership where vehicle=$1', [v2.id])).rows[0].customer,
        cC.customer,
      )
      // Two at once: one vehicle.
      const race = await Promise.all([reg(cA, body(3)), reg(cA, body(3))])
      assert.deepEqual(
        race.map((r) => r.status),
        [200, 200],
      )
      assert.equal(
        (
          await q.query('select count(*)::int c from vehicle where normalized_plate=$1', [
            normalizePlate(plate(3)),
          ])
        ).rows[0].c,
        1,
      )

      // A job on vehicle 1 for customer A, and a task that assigns tech.
      const job = randomUUID(),
        job2 = randomUUID()
      L.jobs.push(job, job2)
      for (const [j, closed] of [
        [job, null],
        [job2, new Date()],
      ]) {
        const request = randomUUID()
        L.requests.push(request)
        await q.query(
          `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','undecided','fees')`,
          [request, 'R' + randomUUID().slice(0, 12), cA.customer, v1.id],
        )
        await q.query(
          `insert into job(id,ref,request,vehicle,owner,coordinator,state,closed_at) values($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            j,
            'J' + randomUUID().slice(0, 12),
            request,
            v1.id,
            cA.customer,
            cs.staff,
            closed ? 'closed' : 'active',
            closed,
          ],
        )
      }
      const task = randomUUID()
      L.tasks.push(task)
      await q.query(
        `insert into task(id,department,role,job,kind,target_type,target,owner,claimed,state) values($1,$2,$3,$4,'k','t',$5,$6,now(),'claimed')`,
        [task, base, rTech, job, randomUUID(), tech.staff],
      )

      // Reads reach through tasks, or organization-wide.
      const ids = async (u, qs = '') =>
        (await (await call('?limit=100' + qs, 'GET', u)).json()).items.map((x) => x.id)
      assert.ok((await ids(cs)).includes(v1.id) && (await ids(cs)).includes(v2.id))
      assert.deepEqual(
        (await ids(tech)).filter((x) => [v1.id, v2.id].includes(x)),
        [v1.id],
        'assigned only',
      )
      assert.deepEqual(await ids(far), [])
      assert.deepEqual(await ids(cs, '&color=' + col), [v1.id])
      assert.deepEqual(await ids(cs, '&make=' + mk2), [])
      for (const bad of ['?make=x', '?limit=0', '?cursor=zz', '?plate=a'])
        assert.equal((await call(bad, 'GET', cs)).status, 400, bad)
      const one = await call('/' + v1.id, 'GET', tech)
      assert.equal(one.status, 200)
      const rec = await one.json()
      assert.deepEqual(
        [rec.plate, rec.vin, rec.mileage, rec.color, 'notes' in rec],
        [plate(1), 'WVWZZZ1JZXW000001', 1000, col, false],
      )
      assert.equal(one.headers.get('etag'), '"1"')
      assert.equal((await call('/' + v2.id, 'GET', tech)).status, 404)
      assert.equal((await call('/' + v1.id, 'GET', far)).status, 404)
      assert.equal((await call('/' + randomUUID(), 'GET', cs)).status, 404)
      assert.equal((await call('/x', 'GET', cs)).status, 400)
      const p1 = await (await call('?limit=1', 'GET', cs)).json()
      assert.ok(p1.next_cursor)
      assert.equal(
        (await call('?make=' + mk1 + '&cursor=' + encodeURIComponent(p1.next_cursor), 'GET', cs)).status,
        400,
      )

      // Patch: the current owner or staff on the vehicle. Notes are staff only.
      const patch = (id, u, b, version, key = randomUUID()) =>
        call('/' + id, 'PATCH', u, b, { key, match: version })
      for (const bad of [
        null,
        {},
        { plate: 'x' },
        { vin: 'bad' },
        { mileage: -2 },
        { notes: ' ' },
        { color: 'x' },
      ])
        assert.equal((await patch(v1.id, cA, bad, 1)).status, 400, JSON.stringify(bad))
      assert.equal(
        (await call('/' + v1.id, 'PATCH', cA, { mileage: 5 }, { match: 1 })).status,
        400,
        'key required',
      )
      assert.equal(
        (await call('/' + v1.id, 'PATCH', cA, { mileage: 5 }, { key: randomUUID() })).status,
        400,
        'If-Match required',
      )
      assert.equal((await patch(v1.id, cB, { mileage: 5000 }, 1)).status, 404, 'not the owner')
      assert.equal((await patch(v1.id, nobody, { mileage: 5000 }, 1)).status, 403)
      assert.equal((await patch(v1.id, far, { mileage: 5000 }, 1)).status, 404)
      await refuse(await patch(v1.id, cA, { notes: 'secret' }, 1), 403, 'FIELD_RESTRICTED')
      await refuse(await patch(v1.id, cA, { mileage: 900 }, 1), 422, 'MILEAGE_DECREASE')
      await refuse(await patch(v1.id, cA, { color: colOff }, 1), 422, 'INVALID_REFERENCE')
      await refuse(await patch(v1.id, cA, { mileage: 1000 }, 1), 422, 'NO_CHANGE')
      assert.equal((await patch(v1.id, cA, { mileage: 5 }, 9)).status, 412)
      const pk = randomUUID()
      const pr = await patch(v1.id, cA, { mileage: 2500, color: col }, 1, pk)
      assert.equal(pr.status, 200)
      const prc = await pr.json()
      assert.deepEqual([prc.version, prc.state], [2, 'updated'])
      assert.deepEqual(
        await (await patch(v1.id, cA, { mileage: 2500, color: col }, 1, pk)).json(),
        prc,
        'replay',
      )
      assert.equal((await patch(v1.id, tech, { notes: 'Brake pads worn' }, 2)).status, 200)
      assert.equal((await patch(v1.id, cs, { vin: 'WVWZZZ1JZXW000009' }, 3)).status, 200)
      const aud = (
        await q.query(
          `select after_data from audit_event where action='vehicle_update' AND target=$1 order by occurred`,
          [v1.id],
        )
      ).rows
      assert.equal(aud.length, 3)
      assert.ok(!JSON.stringify(aud).includes('Brake pads'), 'notes never reach the audit trail')

      // Technical: assigned staff only, and it carries the notes.
      const tc = await call(`/${v1.id}/technical`, 'GET', tech)
      assert.equal(tc.status, 200)
      assert.deepEqual(await tc.json(), {
        id: v1.id,
        notes: 'Brake pads worn',
        mileage: 2500,
        vin: 'WVWZZZ1JZXW000009',
      })
      assert.equal(
        (await call(`/${v1.id}/technical`, 'GET', mate)).status,
        404,
        'department scope is not assignment',
      )
      assert.equal(
        (await call(`/${v1.id}/technical`, 'GET', sa)).status,
        404,
        'nor is organization scope',
      )
      assert.equal((await call(`/${v1.id}/technical`, 'GET', far)).status, 404)
      assert.equal((await call(`/${v1.id}/technical`, 'GET', nobody)).status, 403)
      assert.equal((await call(`/${v1.id}/technical`, 'GET', cA)).status, 403)
      assert.equal((await call(`/${v2.id}/technical`, 'GET', tech)).status, 404)

      // History: the customer's own jobs, plus what a seller shares.
      const hist = async (u, id = v1.id, qs = '') => call(`/${id}/history${qs}`, 'GET', u)
      assert.equal((await hist(cs)).status, 403, 'staff read jobs elsewhere')
      assert.equal((await hist(null)).status, 401)
      assert.equal((await hist(cB)).status, 404)
      assert.equal((await hist(cA, 'x')).status, 400)
      const h = await (await hist(cA)).json()
      assert.deepEqual(h.items.map((x) => x.id).sort(), [job, job2].sort())
      const closed = h.items.find((x) => x.id === job2)
      assert.deepEqual([closed.state, typeof closed.closed_at], ['closed', 'string'])
      assert.equal('closed_at' in h.items.find((x) => x.id === job), false)
      const hp = await (await hist(cA, v1.id, '?limit=1')).json()
      assert.ok(hp.next_cursor)
      assert.equal(
        (await hist(cA, v2.id, '?cursor=' + encodeURIComponent(hp.next_cursor))).status,
        400,
        'cursor is bound to the vehicle',
      )

      // Transfer: SA only, atomic, with consent evidence and chosen history.
      const consent = await asset()
      const xfer = (id, u, b, version, key = randomUUID()) =>
        call(`/${id}/transfer`, 'POST', u, b, { key, match: version })
      // Relative to the stored start, so a small clock difference between this machine and the database cannot matter.
      const startedAt = new Date(
        (await q.query('select starts from ownership where vehicle=$1', [v1.id])).rows[0].starts,
      ).getTime()
      const at = () => new Date(startedAt + 2000).toISOString()
      const tb = (o = {}) => ({
        new_customer: cB.customer,
        consent,
        shared_jobs: [job],
        effective_at: at(),
        ...o,
      })
      assert.equal((await xfer(v1.id, cs, tb(), 4)).status, 403)
      assert.equal((await xfer(v1.id, cA, tb(), 4)).status, 403)
      for (const bad of [
        null,
        {},
        tb({ extra: 1 }),
        tb({ shared_jobs: [job, job] }),
        tb({ shared_jobs: 'x' }),
        tb({ effective_at: 'tomorrow' }),
        tb({ consent: 'x' }),
        { ...tb(), shared_jobs: undefined },
      ])
        assert.equal((await xfer(v1.id, sa, bad, 4)).status, 400, JSON.stringify(bad))
      assert.equal((await xfer(randomUUID(), sa, tb(), 1)).status, 404)
      assert.equal((await xfer(v1.id, sa, tb(), 9)).status, 412)
      await refuse(await xfer(v1.id, sa, tb({ new_customer: cA.customer }), 4), 422, 'SAME_OWNER')
      await refuse(await xfer(v1.id, sa, tb({ new_customer: randomUUID() }), 4), 422, 'UNKNOWN_CUSTOMER')
      await refuse(
        await xfer(v1.id, sa, tb({ consent: await asset('quarantined') }), 4),
        422,
        'INVALID_CONSENT',
      )
      await refuse(await xfer(v1.id, sa, tb({ consent: randomUUID() }), 4), 422, 'INVALID_CONSENT')
      await refuse(
        await xfer(v1.id, sa, tb({ shared_jobs: [randomUUID()] }), 4),
        422,
        'INVALID_SHARED_JOBS',
      )
      await refuse(
        await xfer(v1.id, sa, tb({ effective_at: new Date(Date.now() + 3600_000).toISOString() }), 4),
        422,
        'INVALID_EFFECTIVE_DATE',
      )
      await refuse(
        await xfer(v1.id, sa, tb({ effective_at: '2000-01-01T00:00:00Z' }), 4),
        422,
        'INVALID_EFFECTIVE_DATE',
      )
      assert.equal(
        (
          await q.query('select count(*)::int c from ownership where vehicle=$1 AND ends IS NULL', [
            v1.id,
          ])
        ).rows[0].c,
        1,
        'refusals change nothing',
      )
      const tk = randomUUID()
      const xr = await xfer(v1.id, sa, tb(), 4, tk)
      assert.equal(xr.status, 200)
      const xrc = await xr.json()
      assert.deepEqual([xrc.version, xrc.state, xrc.related.length], [5, 'transferred', 1])
      assert.deepEqual(await (await xfer(v1.id, sa, tb(), 4, tk)).json(), xrc, 'replay')
      assert.equal(
        (await xfer(v1.id, sa, tb({ shared_jobs: [] }), 4, tk)).status,
        409,
        'same key other content',
      )
      const owners = (
        await q.query(
          'select customer,ends is null open,verified_by,consent from ownership where vehicle=$1 order by starts',
          [v1.id],
        )
      ).rows
      assert.deepEqual(owners, [
        { customer: cA.customer, open: false, verified_by: null, consent: null },
        { customer: cB.customer, open: true, verified_by: sa.staff, consent },
      ])
      assert.equal(
        (
          await q.query('select count(*)::int c from ownership where vehicle=$1 AND ends IS NULL', [
            v1.id,
          ])
        ).rows[0].c,
        1,
      )
      assert.equal(
        (await q.query('select owner from job where id=$1', [job])).rows[0].owner,
        cA.customer,
        'history keeps its original attribution',
      )
      // The new owner now rules the vehicle. The old owner is out.
      assert.equal((await patch(v1.id, cB, { mileage: 3000 }, 5)).status, 200)
      assert.equal((await patch(v1.id, cA, { mileage: 3100 }, 6)).status, 404)
      // The new owner sees only the job that was shared. The seller still sees theirs.
      assert.deepEqual(
        (await (await hist(cB)).json()).items.map((x) => x.id),
        [job],
      )
      assert.deepEqual((await (await hist(cA)).json()).items.map((x) => x.id).sort(), [job, job2].sort())
      // A vehicle that now belongs to someone else is a review case for the old owner.
      await refuse(await reg(cA, body(1)), 409, 'OWNERSHIP_REVIEW')
      // Grants are live.
      await q.query(`update grant_rule set active=false where operation='get_vehicles' AND role=$1`, [
        rCs,
      ])
      assert.equal((await call('', 'GET', cs)).status, 403)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const veh = (
        await q
          .query('select id from vehicle where normalized_plate like $1', [
            'P%' + tag.slice(2).toUpperCase(),
          ])
          .catch(() => ({ rows: [] }))
      ).rows.map((r) => r.id)
      await run('delete from audit_event where target=any($1) OR actor=any($2)', [
        [...veh, ...L.tasks],
        made,
      ])
      await run(
        'delete from history_share where ownership in (select id from ownership where vehicle=any($1))',
        [veh],
      )
      await run('delete from ownership where vehicle=any($1)', [veh])
      await run('delete from task where id=any($1)', [L.tasks])
      await run('delete from job where id=any($1)', [L.jobs])
      await run('delete from request where id=any($1)', [L.requests])
      await run('delete from vehicle where id=any($1)', [veh])
      await run('delete from asset where id=any($1)', [assets])
      await run('delete from lookup where id=any($1)', [[...lookups].reverse()])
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
