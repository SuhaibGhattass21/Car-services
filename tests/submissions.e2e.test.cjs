require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('submissions: read scoped to the work they belong to', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'sb' + randomBytes(4).toString('hex'),
    base = randomUUID(),
    other = randomUUID(),
    roles = {
      org: randomUUID(),
      dept: randomUUID(),
      own: randomUUID(),
      asg: randomUUID(),
      none: randomUUID(),
    },
    made = [],
    make = randomUUID(),
    model = randomUUID(),
    vehicle = randomUUID(),
    template = randomUUID(),
    requests = [randomUUID(), randomUUID()],
    subs = [randomUUID(), randomUUID(), randomUUID()]
  let app,
    n = 0
  const account = async (name, o = {}) => {
    const { kind = 'staff', dept = base } = o
    const p = randomUUID(),
      token = randomBytes(32).toString('base64url'),
      staff = randomUUID()
    made.push(p)
    await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
      p,
      kind,
      kind === 'customer' ? null : `${name}-${tag}`,
      kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
    ])
    if (kind !== 'customer')
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, dept],
      )
    await q.query(
      `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
      [randomUUID(), p, tokenHash(token)],
    )
    return { p, token, staff }
  }
  const give = (u, role) =>
    q.query(`insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`, [
      randomUUID(),
      u.staff,
      role,
    ])
  try {
    await q.connect()
    for (const [id, code] of [
      [base, 'base'],
      [other, 'other'],
    ])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [id, tag + code],
      )
    for (const id of Object.values(roles))
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        id,
        `r${n++}-${tag}`,
      ])
    for (const op of ['get_submissions', 'get_submissions_id'])
      for (const [role, scope] of [
        [roles.org, 'organization'],
        [roles.dept, 'department'],
        [roles.own, 'own'],
        [roles.asg, 'assigned'],
      ])
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
          [randomUUID(), role, op, scope],
        )
    const admin = await account('admin'),
      narrow = await account('narrow'),
      rival = await account('rival', { dept: other }),
      assignee = await account('assignee'),
      worker = await account('worker'),
      mate = await account('mate', { dept: other }),
      nobody = await account('nobody'),
      cust = await account('c', { kind: 'customer' })
    await give(admin, roles.org)
    await give(narrow, roles.dept)
    await give(rival, roles.dept)
    await give(assignee, roles.asg)
    await give(worker, roles.own)
    await give(mate, roles.own)
    await give(nobody, roles.none)
    for (const [id, code] of [
      [make, 'mk'],
      [model, 'md'],
    ])
      await q.query(
        `insert into lookup(id,family,code,label_en,label_ar,active) values($1,$2,$3,'x','x',true)`,
        [id, code === 'mk' ? 'make' : 'model', code + tag],
      )
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    for (const r of requests)
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,NULL,'+201000000001','G','otp',$3,'app','scheduled',false,'x','addr','undecided','fees')`,
        [r, 'R' + randomUUID().slice(0, 12), vehicle],
      )
    await q.query(
      `insert into template(id,kind,code,revision,rules,state) values($1,'intake',$2,1,'{}','published')`,
      [template, 'tp' + tag],
    )
    // s0: by worker on request 0. s1: by mate on request 1. s2: no request, no author.
    for (const [id, request, author] of [
      [subs[0], requests[0], worker.p],
      [subs[1], requests[1], mate.p],
      [subs[2], null, null],
    ])
      await q.query(
        `insert into submission(id,template,request,author,captured) values($1,$2,$3,$4,now())`,
        [id, template, request, author],
      )
    const task = (dept, request, owner) =>
      q.query(
        `insert into task(id,department,role,request,kind,target_type,target,owner,claimed,state) values($1,$2,$3,$4,'k','t',$5,$6,$7,$8)`,
        [
          randomUUID(),
          dept,
          roles.none,
          request,
          randomUUID(),
          owner,
          owner ? new Date() : null,
          owner ? 'claimed' : 'queued',
        ],
      )
    await task(base, requests[0], assignee.staff)
    await task(other, requests[1], null)

    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/submissions'
    const get = (path, u) =>
      fetch(url + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const mine = async (u, qs = '') => {
      const r = await get('?limit=100' + qs, u)
      assert.equal(r.status, 200, await r.clone().text())
      return (await r.json()).items
        .map((x) => x.id)
        .filter((id) => subs.includes(id))
        .sort()
    }
    const sorted = (...ids) => ids.sort()

    assert.equal((await get('')).status, 401)
    for (const u of [nobody, cust]) {
      assert.equal((await get('', u)).status, 403)
      assert.equal((await get('/' + subs[0], u)).status, 403)
    }
    // Reach.
    assert.deepEqual(await mine(admin), sorted(...subs))
    assert.deepEqual(await mine(narrow), [subs[0]], 'department: its tasks and its people')
    assert.deepEqual(await mine(rival), [subs[1]])
    assert.deepEqual(await mine(assignee), [subs[0]], 'assigned: work they own')
    assert.deepEqual(await mine(worker), [subs[0]], 'own: what they wrote')
    assert.deepEqual(await mine(mate), [subs[1]])
    // Single read follows the same reach. Out of reach looks missing.
    for (const [u, ok, no] of [
      [narrow, subs[0], subs[1]],
      [rival, subs[1], subs[0]],
      [assignee, subs[0], subs[1]],
      [worker, subs[0], subs[2]],
      [mate, subs[1], subs[0]],
    ]) {
      assert.equal((await get('/' + ok, u)).status, 200)
      assert.equal((await get('/' + no, u)).status, 404)
    }
    assert.equal((await get('/' + subs[2], admin)).status, 200)
    assert.equal((await get('/' + randomUUID(), admin)).status, 404)
    assert.equal((await get('/nope', admin)).status, 400)

    // Shape.
    const r = await get('/' + subs[0], admin)
    assert.equal(r.headers.get('cache-control'), 'no-store')
    assert.equal(r.headers.get('etag'), '"1"')
    const s0 = await r.json()
    assert.deepEqual(Object.keys(s0).sort(), [
      'author',
      'captured',
      'created_at',
      'id',
      'request',
      'template',
      'updated_at',
      'version',
    ])
    assert.deepEqual([s0.template, s0.request, s0.author], [template, requests[0], worker.p])
    assert.match(s0.captured, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/)
    const s2 = await (await get('/' + subs[2], admin)).json()
    assert.deepEqual(
      Object.keys(s2).sort(),
      ['captured', 'created_at', 'id', 'template', 'updated_at', 'version'],
      'unset links are omitted',
    )

    // Filters narrow reach but never widen it.
    assert.deepEqual(await mine(admin, '&request=' + requests[1]), [subs[1]])
    assert.deepEqual(await mine(admin, '&author=' + worker.p), [subs[0]])
    assert.deepEqual(await mine(admin, '&template=' + template), sorted(...subs))
    assert.deepEqual(await mine(admin, '&work=' + randomUUID()), [])
    assert.deepEqual(await mine(admin, '&handover=' + randomUUID()), [])
    assert.deepEqual(await mine(narrow, '&request=' + requests[1]), [])
    assert.deepEqual(await mine(worker, '&author=' + mate.p), [])
    for (const bad of ['?request=x', '?limit=0', '?cursor=zz', '?author=1'])
      assert.equal((await get(bad, admin)).status, 400, bad)

    // Paging. The cursor belongs to its filters.
    const seen = []
    let cursor
    for (let i = 0; i < 50; i++) {
      const pg = await (
        await get(
          '?template=' + template + '&limit=1' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
          admin,
        )
      ).json()
      seen.push(...pg.items.map((x) => x.id))
      cursor = pg.next_cursor
      if (!cursor) break
    }
    assert.deepEqual(seen.sort(), sorted(...subs))
    const first = await (await get('?template=' + template + '&limit=1', admin)).json()
    assert.equal(
      (await get('?request=' + requests[0] + '&cursor=' + encodeURIComponent(first.next_cursor), admin))
        .status,
      400,
    )
    assert.deepEqual((await (await get('?updated_after=2999-01-01T00:00:00Z', admin)).json()).items, [])

    // Grants are live. An ended role loses reach at once.
    await q.query(`update grant_rule set active=false where role=$1`, [roles.org])
    assert.equal((await get('', admin)).status, 403)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from submission where id=any($1)', [subs])
    await run('delete from task where department=any($1)', [[base, other]])
    await run('delete from request where id=any($1)', [requests])
    await run('delete from vehicle where id=$1', [vehicle])
    await run('delete from template where id=$1', [template])
    await run('delete from lookup where id=any($1)', [[make, model]])
    await run('delete from staff_role where role=any($1)', [Object.values(roles)])
    await run('delete from grant_rule where role=any($1)', [Object.values(roles)])
    await run('delete from role where id=any($1)', [Object.values(roles)])
    await run('delete from session_record where actor=any($1)', [made])
    await run('delete from staff where actor=any($1)', [made])
    await run('delete from principal where id=any($1)', [made])
    await run('delete from department where id=any($1)', [[base, other]])
    await q.end().catch(() => {})
  }
})
