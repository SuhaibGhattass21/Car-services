require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('answers: read scoped to the submission they belong to', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'an' + randomUUID().slice(0, 8),
    base = randomUUID(),
    other = randomUUID(),
    roles = {
      org: randomUUID(),
      dept: randomUUID(),
      own: randomUUID(),
      asg: randomUUID(),
      work: randomUUID(),
    },
    made = [],
    staffIds = [],
    make = randomUUID(),
    model = randomUUID(),
    vehicle = randomUUID(),
    template = randomUUID(),
    questions = [randomUUID(), randomUUID(), randomUUID()],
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
    if (kind !== 'customer') {
      staffIds.push(staff)
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [staff, p, 'E' + name + tag, dept],
      )
    }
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
    for (const op of ['get_answers', 'get_answers_id'])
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

    // A form with three questions, and three submissions: the first tied to a request that work in
    // the base department is assigned to, the second to a request in the other department, the third to nothing.
    for (const [id, code] of [
      [make, 'mk'],
      [model, 'md'],
    ])
      await q.query(
        `insert into lookup(id,family,code,label_en,label_ar,active) values($1,'atest',$2,'x','x',true)`,
        [id, code + tag],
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
    for (const [i, id] of questions.entries())
      await q.query(
        `insert into question(id,template,code,position,label_en,label_ar,kind,required,critical) values($1,$2,$3,$4,'q','q','text',false,false)`,
        [id, template, 'q' + i, i],
      )
    for (const [i, [id, request, author]] of [
      [subs[0], requests[0], worker.p],
      [subs[1], requests[1], mate.p],
      [subs[2], null, null],
    ].entries())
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
          roles.work,
          request,
          randomUUID(),
          owner,
          owner ? new Date() : null,
          owner ? 'claimed' : 'queued',
        ],
      )
    await task(base, requests[0], assignee.staff)
    await task(other, requests[1], null)
    const answer = async (sub, qn, status, value, note, age = 0) => {
      const id = randomUUID()
      await q.query(
        `insert into answer(id,submission,question,status,value,note,updated_at) values($1,$2,$3,$4,$5,$6,now()-($7||' minutes')::interval)`,
        [id, sub, qn, status, value === null ? null : JSON.stringify(value), note, String(age)],
      )
      return id
    }
    const a1 = await answer(subs[0], questions[0], 'answered', { code: 'good' }, null, 30),
      a2 = await answer(subs[0], questions[1], 'unknown', null, 'could not see', 20),
      a3 = await answer(subs[0], questions[2], 'na', null, null, 10),
      b1 = await answer(subs[1], questions[0], 'answered', { value: 42 }, null, 5),
      c1 = await answer(subs[2], questions[0], 'answered', { lat: 30.1, lon: 31.2 }, null, 1)
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/api/v1/answers'
    const call = (s, u) => fetch(url + s, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
    const ids = async (u, qs = '') => {
      const seen = []
      let cursor
      do {
        const page = await (await call('?limit=2' + qs + (cursor ? '&cursor=' + cursor : ''), u)).json()
        seen.push(...page.items.map((i) => i.id))
        cursor = page.next_cursor
      } while (cursor)
      assert.equal(new Set(seen).size, seen.length)
      return seen.filter((i) => [a1, a2, a3, b1, c1].includes(i))
    }

    // Sessions and grants. Customers never read answers.
    for (const s of ['', '/' + a1]) assert.equal((await call(s, null)).status, 401)
    for (const u of [nobody, cust])
      for (const s of ['', '/' + a1]) assert.equal((await call(s, u)).status, 403)
    assert.equal((await call('/nope', admin)).status, 400)
    for (const s of [
      '?limit=0',
      '?x=1',
      '?submission=zz',
      '?question=1',
      '?cursor=zz',
      '?updated_after=today',
    ])
      assert.equal((await call(s, admin)).status, 400, s)

    // Reach follows the submission.
    assert.deepEqual((await ids(admin)).sort(), [a1, a2, a3, b1, c1].sort())
    assert.deepEqual(
      (await ids(narrow)).sort(),
      [a1, a2, a3].sort(),
      'base department: its assigned request and its author',
    )
    assert.deepEqual((await ids(rival)).sort(), [b1].sort(), 'other department: its task and its author')
    assert.deepEqual((await ids(assignee)).sort(), [a1, a2, a3].sort(), 'assigned to the work')
    assert.deepEqual((await ids(worker)).sort(), [a1, a2, a3].sort(), 'author')
    assert.deepEqual(await ids(mate), [b1])
    for (const [who, id, status] of [
      [admin, c1, 200],
      [narrow, a2, 200],
      [narrow, b1, 404],
      [rival, a1, 404],
      [assignee, b1, 404],
      [worker, c1, 404],
      [mate, a1, 404],
    ])
      assert.equal((await call('/' + id, who)).status, status, id)
    assert.equal((await call('/' + randomUUID(), admin)).status, 404)

    // Shape: typed values, unknown and not applicable carry no value.
    let r = await call('/' + a1, admin)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('etag'), '"1"')
    assert.equal(r.headers.get('cache-control'), 'no-store')
    const x = await r.json()
    assert.deepEqual(Object.keys(x).sort(), [
      'created_at',
      'id',
      'question',
      'status',
      'submission',
      'updated_at',
      'value',
      'version',
    ])
    assert.deepEqual(
      [x.status, x.value, x.submission, x.question],
      ['answered', { code: 'good' }, subs[0], questions[0]],
    )
    const u = await (await call('/' + a2, admin)).json()
    assert.deepEqual([u.status, u.note, 'value' in u], ['unknown', 'could not see', false])
    const na = await (await call('/' + a3, admin)).json()
    assert.deepEqual([na.status, 'value' in na, 'note' in na], ['na', false, false])
    assert.deepEqual((await (await call('/' + c1, admin)).json()).value, { lat: 30.1, lon: 31.2 })

    // Filters never widen reach. Paging and updated_after.
    assert.deepEqual((await ids(admin, '&submission=' + subs[0])).sort(), [a1, a2, a3].sort())
    assert.deepEqual((await ids(admin, '&question=' + questions[0])).sort(), [a1, b1, c1].sort())
    assert.deepEqual(await ids(narrow, '&submission=' + subs[1]), [])
    assert.deepEqual(await ids(admin, '&submission=' + subs[0] + '&question=' + questions[2]), [a3])
    const t = (
      await q.query(
        `select to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') t from answer where id=$1`,
        [a2],
      )
    ).rows[0].t
    assert.deepEqual((await ids(admin, '&updated_after=' + t)).sort(), [a3, b1, c1].sort())
    const c = (await (await call('?limit=1', admin)).json()).next_cursor
    assert.equal((await call('?limit=1&submission=' + subs[0] + '&cursor=' + c, admin)).status, 400)

    // Grants are live.
    await q.query(`update grant_rule set active=false where role=$1 AND operation='get_answers'`, [
      roles.org,
    ])
    assert.equal((await call('', admin)).status, 403)
    assert.equal((await call('/' + a1, admin)).status, 200)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from answer where submission=any($1)', [subs])
    await run('delete from submission where id=any($1)', [subs])
    await run('delete from task where department=any($1)', [[base, other]])
    await run('delete from question where template=$1', [template])
    await run('delete from template where id=$1', [template])
    await run('delete from request where id=any($1)', [requests])
    await run('delete from vehicle where id=$1', [vehicle])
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
