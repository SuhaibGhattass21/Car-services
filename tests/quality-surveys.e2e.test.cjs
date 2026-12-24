require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('surveys: a voluntary answer, once, from the job owner', { timeout: 120000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'sv' + randomBytes(4).toString('hex'),
    dept = randomUUID(),
    made = [],
    roles = [],
    keys = [],
    jobs = [],
    requests = [],
    vehicles = [],
    lookups = [],
    surveys = []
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
    lookups.push(id)
    await q.query(
      `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,'x','x',true)`,
      [id, family, 'c' + id.slice(0, 8), parent],
    )
    return id
  }
  try {
    await q.connect()
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      dept,
      tag,
    ])
    const cs = await account('staff', [
        ['get_surveys', 'organization'],
        ['get_surveys_id', 'organization'],
      ]),
      lim = await account('staff', [
        ['get_surveys', 'assigned'],
        ['get_surveys_id', 'assigned'],
      ]),
      nobody = await account('staff'),
      owner = await account('customer'),
      other = await account('customer')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const root = (await app.getUrl()) + '/api/v1'
    const make = await lookup('make'),
      model = await lookup('model', make)
    const vehicle = randomUUID()
    vehicles.push(vehicle)
    await q.query(
      `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
      [vehicle, make, model, tag],
    )
    const survey = async (creator) => {
      const req = randomUUID(),
        j = randomUUID(),
        s = randomUUID()
      requests.push(req)
      jobs.push(j)
      surveys.push(s)
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state,creator)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed',$4)`,
        [req, 'R' + req.slice(0, 12), vehicle, creator.p],
      )
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,state,closed_at,owner) values($1,$2,$3,$4,$5,'closed',now(),$6)`,
        [j, 'J' + j.slice(0, 12), req, vehicle, cs.id, creator.id],
      )
      await q.query(`insert into survey(id,job,invited) values($1,$2,now())`, [s, j])
      return { id: s, job: j }
    }
    const A = await survey(owner),
      B = await survey(other)
    const call = (path, u, o = {}) => {
      const key = o.key ?? (o.method === 'POST' ? randomUUID() : null)
      if (key) keys.push(key)
      return fetch(root + '/surveys' + path, {
        method: o.method ?? 'GET',
        headers: {
          ...(o.body ? { 'content-type': 'application/json' } : {}),
          ...(u ? { authorization: 'Bearer ' + u.token } : {}),
          ...(key && o.key !== '' ? { 'idempotency-key': key } : {}),
        },
        body: o.body ? JSON.stringify(o.body) : undefined,
      })
    }
    const answer = (id, body, u = owner, key) =>
      call('/' + id + '/respond', u, { method: 'POST', body, key })

    // Staff read invitations and, once answered, the answer
    const r0 = await call('/' + A.id, cs)
    assert.equal(r0.status, 200)
    const s0 = await r0.json()
    assert.equal(s0.job, A.job)
    assert.equal(s0.score, undefined)
    assert.equal(s0.responded, undefined)
    assert.equal(r0.headers.get('etag'), '"1"')
    assert.deepEqual(
      (await (await call('?job=' + A.job, cs)).json()).items.map((x) => x.id),
      [A.id],
    )
    assert.equal((await (await call('?job=' + A.job, lim)).json()).items.length, 0)
    assert.equal((await call('/' + A.id, lim)).status, 404)
    assert.equal((await call('/' + A.id, nobody)).status, 403)
    assert.equal((await call('/' + A.id, owner)).status, 403)
    assert.equal((await call('?job=nope', cs)).status, 400)
    assert.equal((await call('/nope', cs)).status, 400)
    assert.equal((await call('/' + randomUUID(), cs)).status, 404)

    // Only the owner answers, with a valid score
    assert.equal((await answer(A.id, { score: 5 }, null)).status, 401)
    assert.equal((await answer(A.id, { score: 5 }, cs)).status, 403)
    assert.equal((await answer(A.id, { score: 5 }, other)).status, 404)
    for (const bad of [
      {},
      { score: -1 },
      { score: 0 },
      { score: 6 },
      { score: 1.5 },
      { score: '5' },
      { score: 5, comments: '' },
      { score: 5, extra: 1 },
      [],
    ])
      assert.equal((await answer(A.id, bad)).status, 400, JSON.stringify(bad))
    assert.equal((await answer(A.id, { score: 5 }, owner, '')).status, 400)
    assert.equal((await answer('nope', { score: 5 })).status, 400)
    assert.equal((await answer(randomUUID(), { score: 5 })).status, 404)
    assert.equal(
      (await q.query('select responded from survey where id=$1', [A.id])).rows[0].responded,
      null,
    )

    // One voluntary answer; a retry with the same key replays it
    const key = randomUUID()
    const marker = 'PRIVATE-' + tag
    const ok = await answer(A.id, { score: 4, comments: marker }, owner, key)
    assert.equal(ok.status, 200)
    const rc = await ok.json()
    assert.equal(rc.state, 'responded')
    assert.equal(rc.version, 2)
    assert.equal(
      (await (await answer(A.id, { score: 4, comments: marker }, owner, key)).json()).version,
      2,
    )
    const row = (await q.query('select score,comments,responded from survey where id=$1', [A.id]))
      .rows[0]
    assert.deepEqual([row.score, row.comments], [4, marker])
    assert.ok(row.responded)
    const again = await answer(A.id, { score: 1 })
    assert.equal(again.status, 409)
    assert.equal((await again.json()).code, 'ALREADY_ANSWERED')
    assert.equal((await q.query('select score from survey where id=$1', [A.id])).rows[0].score, 4)
    // The words reach staff reading surveys, never the audit trail
    const s1 = await (await call('/' + A.id, cs)).json()
    assert.deepEqual([s1.score, s1.comments], [4, marker])
    assert.ok(s1.responded)
    const audit = (await q.query(`select after_data from audit_event where target=$1`, [A.id])).rows
    assert.equal(audit.length, 1)
    assert.ok(!JSON.stringify(audit).includes(marker))
    // The lowest score is a valid answer without comments
    assert.equal((await answer(B.id, { score: 1 }, other)).status, 200)
    assert.equal(
      (await q.query('select comments from survey where id=$1', [B.id])).rows[0].comments,
      null,
    )
  } finally {
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from audit_event where target=any($1)', [surveys])
    await run('delete from survey where id=any($1)', [surveys])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from dedup where key=any($1)', [keys])
    if (app) await app.close().catch(() => {})
    await run('delete from job where id=any($1)', [jobs])
    await run('delete from request where id=any($1)', [requests])
    await run('delete from vehicle where id=any($1)', [vehicles])
    await run('delete from lookup where id=any($1)', [[...lookups].reverse()])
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
})
