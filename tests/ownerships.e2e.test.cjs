require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('ownerships: staff read who owns which vehicle', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'ow' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    other = randomUUID(),
    made = [],
    roles = [],
    L = { lookups: [], vehicles: [], requests: [], jobs: [], tasks: [], owns: [], assets: [] }
  let app
  const account = async (name, kind, grants = [], dept = base) => {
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
    else {
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, dept],
      )
      const r = randomUUID()
      roles.push(r)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        r,
        `${name}-${tag}`,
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
    for (const [d, c] of [
      [base, 'a'],
      [other, 'b'],
    ])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [d, tag + c],
      )
    const ops = ['get_ownerships', 'get_ownerships_id']
    const grant = (scope) => ops.map((o) => [o, scope])
    const cs = await account('cs', 'staff', grant('organization'))
    const tech = await account('tech', 'staff', grant('assigned'))
    const dm = await account('dm', 'staff', grant('department'))
    const outsider = await account('out', 'staff', grant('department'), other)
    const nobody = await account('no', 'staff')
    const A = await account('a', 'customer'),
      B = await account('b', 'customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1/ownerships'
    const call = (u, path = '') =>
      fetch(root + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const ids = async (u, qs = '') => {
      const out = []
      let cursor = ''
      for (;;) {
        const r = await call(u, `?limit=100${qs}${cursor}`)
        assert.equal(r.status, 200)
        const x = await r.json()
        out.push(...x.items.map((i) => i.id))
        if (!x.next_cursor) return out
        cursor = '&cursor=' + encodeURIComponent(x.next_cursor)
      }
    }
    const make = await lookup('make'),
      model = await lookup('model', make)
    const vehicle = async (n) => {
      const id = randomUUID()
      L.vehicles.push(id)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4||$5)`,
        [id, make, model, n, tag],
      )
      return id
    }
    const v1 = await vehicle(1),
      v2 = await vehicle(2)
    const consent = randomUUID()
    L.assets.push(consent)
    await q.query(
      `insert into asset(id,object_key,media_type,bytes,checksum,state) values($1,$2,'application/pdf',10,'c','clean')`,
      [consent, 'k/' + consent],
    )
    const own = async (c, v, o = {}) => {
      const id = randomUUID()
      L.owns.push(id)
      await q.query(
        `insert into ownership(id,customer,vehicle,starts,declaration,ends,verified_by,consent) values($1,$2,$3,now()-interval '5 day',now()-interval '5 day',$4,$5,$6)`,
        [id, c.customer, v, o.ends ?? null, o.verified ?? null, o.consent ?? null],
      )
      return id
    }
    const o2 = await own(B, v1, { ends: new Date(Date.now() - 86400_000), verified: cs.staff, consent })
    const o1 = await own(A, v1),
      o3 = await own(A, v2)
    // A task on vehicle 1 for the technician.
    const request = randomUUID(),
      job = randomUUID(),
      rTech = randomUUID()
    L.requests.push(request)
    L.jobs.push(job)
    roles.push(rTech)
    await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [rTech, 'tk-' + tag])
    await q.query(
      `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','undecided','confirmed')`,
      [request, 'R' + request.slice(0, 12), A.customer, v1],
    )
    await q.query(
      `insert into job(id,ref,request,vehicle,owner,coordinator,state) values($1,$2,$3,$4,$5,$6,'active')`,
      [job, 'J' + job.slice(0, 12), request, v1, A.customer, cs.staff],
    )
    const task = randomUUID()
    L.tasks.push(task)
    await q.query(
      `insert into task(id,department,role,job,kind,target_type,target,owner,claimed,state) values($1,$2,$3,$4,'k','t',$5,$6,now(),'claimed')`,
      [task, base, rTech, job, randomUUID(), tech.staff],
    )

    // Access.
    assert.equal((await call(null)).status, 401)
    assert.equal((await call(null, '/' + o1)).status, 401)
    for (const u of [A, nobody]) {
      assert.equal((await call(u)).status, 403)
      assert.equal((await call(u, '/' + o1)).status, 403)
    }

    // Organization sees all, in shape.
    const mine = [o1, o2, o3]
    assert.deepEqual((await ids(cs)).filter((x) => mine.includes(x)).sort(), mine.sort())
    const res = await call(cs, '/' + o2)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('etag'), '"1"')
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const rec = await res.json()
    assert.deepEqual(
      [rec.customer, rec.vehicle, rec.verified_by, rec.consent],
      [B.customer, v1, cs.staff, consent],
    )
    assert.ok(rec.ends && rec.starts && rec.declaration)
    // Open ownerships have no end, and no verifier or consent when none was recorded.
    assert.deepEqual(Object.keys(await (await call(cs, '/' + o1)).json()).sort(), [
      'created_at',
      'customer',
      'declaration',
      'id',
      'starts',
      'updated_at',
      'vehicle',
      'version',
    ])
    // Filters.
    assert.deepEqual(await ids(cs, '&customer=' + B.customer), [o2])
    assert.deepEqual((await ids(cs, '&vehicle=' + v1)).sort(), [o1, o2].sort())
    assert.deepEqual(await ids(cs, '&verified_by=' + cs.staff), [o2])
    assert.deepEqual(await ids(cs, '&consent=' + consent), [o2])
    assert.deepEqual(await ids(cs, `&customer=${A.customer}&vehicle=${v2}`), [o3])
    assert.equal((await call(cs, '?vehicle=nope')).status, 400)
    assert.equal((await call(cs, '?limit=0')).status, 400)

    // Reach: the technician and the department reach vehicle 1 only. Another department reaches none.
    assert.deepEqual((await ids(tech)).filter((x) => mine.includes(x)).sort(), [o1, o2].sort())
    assert.deepEqual((await ids(dm)).filter((x) => mine.includes(x)).sort(), [o1, o2].sort())
    assert.deepEqual(
      (await ids(outsider)).filter((x) => mine.includes(x)),
      [],
    )
    assert.equal((await call(tech, '/' + o1)).status, 200)
    assert.equal((await call(tech, '/' + o3)).status, 404)
    assert.equal((await call(outsider, '/' + o1)).status, 404)
    assert.equal((await call(cs, '/' + randomUUID())).status, 404)
    assert.equal((await call(cs, '/nope')).status, 400)

    // Paging, with a cursor bound to its filters.
    const p1 = await (await call(cs, '?limit=1')).json()
    assert.ok(p1.next_cursor)
    assert.equal((await call(cs, '?limit=1&cursor=' + encodeURIComponent(p1.next_cursor))).status, 200)
    assert.equal(
      (await call(cs, `?limit=1&vehicle=${v1}&cursor=` + encodeURIComponent(p1.next_cursor))).status,
      400,
    )
    const future = encodeURIComponent(new Date(Date.now() + 3600_000).toISOString())
    assert.deepEqual((await (await call(cs, '?updated_after=' + future)).json()).items, [])
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from ownership where id=any($1)', [L.owns])
    await run('delete from task where id=any($1)', [L.tasks])
    await run('delete from job where id=any($1)', [L.jobs])
    await run('delete from request where id=any($1)', [L.requests])
    await run('delete from asset where id=any($1)', [L.assets])
    await run('delete from vehicle where id=any($1)', [L.vehicles])
    await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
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
})
