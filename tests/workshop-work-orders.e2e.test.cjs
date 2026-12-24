require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test('work orders: assign, feedback, specification and transitions', { timeout: 180000 }, async () => {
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
  const quotes = [],
    holds = [],
    resv = [],
    feeds = [],
    rsrc = []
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
    await q.query(`insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`, [
      dept,
      tag,
    ])
    const ids = [
        'get_work_orders_id_feedback',
        'get_work_orders_id_specification',
        'post_work_orders_id_assign',
        'post_work_orders_id_feedback',
        'post_work_orders_id_transition',
      ],
      has = (...ops) => ids.filter((o) => ops.includes(o)),
      grant = (scope, ...ops) => has(...ops).map((o) => [o, scope]),
      ops = await account(
        'staff',
        grant(
          'organization',
          'post_work_orders_id_assign',
          'post_work_orders_id_transition',
          'get_work_orders_id_feedback',
        ),
      ),
      tech = await account(
        'staff',
        grant(
          'assigned',
          'post_work_orders_id_feedback',
          'post_work_orders_id_transition',
          'get_work_orders_id_specification',
        ),
      ),
      sup = await account('staff', grant('organization', ...ids)),
      reader = await account('staff', grant('organization', 'get_work_orders_id_feedback')),
      spec = await account('staff', grant('organization', 'get_work_orders_id_specification')),
      mgr = await account('staff', grant('department', 'get_work_orders_id_feedback')),
      qc = await account('staff', [['post_work_orders_id_qc', 'organization']]),
      lim = await account('staff', [
        ['post_work_orders_id_assign', 'assigned'],
        ['post_work_orders_id_transition', 'assigned'],
      ]),
      nobody = await account('staff'),
      owner = await account('customer')
    const qcRoles = (await q.query('select role from staff_role where staff=$1', [qc.id])).rows.map(
      (r) => r.role,
    )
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
    const base = url.replace('/requests', '/work-orders')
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
    const wshop = async (o = {}) => {
      const id = randomUUID()
      providers.push(id)
      await q.query(
        `insert into provider(id,name,kind,internal,phone,address,contacts,capabilities,active) values($1,$2,$3,true,'+201000000005','addr','{"people":[]}','[]',$4)`,
        [id, 'pv' + tag, o.kind ?? 'workshop', o.active ?? true],
      )
      return id
    }
    const W1 = await wshop(),
      W2 = await wshop(),
      Wsup = await wshop({ kind: 'supplier' }),
      Wdead = await wshop({ active: false })
    const newRes = async (workshop) => {
      const id = randomUUID()
      rsrc.push(id)
      await q.query(
        `insert into resource(id,workshop,kind,label,specialty,available) values($1,$2,'bay','Bay','x',true)`,
        [id, workshop],
      )
      return id
    }
    const R1 = await newRes(W1),
      R2 = await newRes(W2)
    const book = async (w, resource, startMin, endMin) => {
      const id = randomUUID()
      resv.push(id)
      await q.query(
        `insert into reservation(id,work,resource,starts,ends,priority,state) values($1,$2,$3,now()+($4::int*interval '1 minute'),now()+($5::int*interval '1 minute'),1,'booked')`,
        [id, w, resource, startMin, endMin],
      )
      return id
    }
    const rsv = async (id) =>
      (await q.query('select state,version from reservation where id=$1', [id])).rows[0]
    const wrow = async (id) => (await q.query('select * from work_order where id=$1', [id])).rows[0]
    const jA = await job({ coordinator: tech.id }),
      jB = await job({ coordinator: sup.id })
    const quote = async (j, w, o = {}) => {
      const id = randomUUID()
      quotes.push(id)
      await q.query(
        `insert into quotation(id,job,ref,revision,kind,policy,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,discount,total,deposit,state)
 values($1,$2,$3,1,'repair',$4,now()+interval '1 day','t','EGP',0,0,0,0,0,0,0,0,$5)`,
        [id, j.id, 'Q' + id.slice(0, 12), policy, o.state ?? 'accepted'],
      )
      for (const [kind, desc, qty, extra] of o.lines ?? [['labor', 'Brake job', 1.5, {}]]) {
        const lid = randomUUID()
        await q.query(
          `insert into quote_line(id,quote,work,kind,description,qty,unit,cost,selling,discount,fee,total,brand,condition)
 values($1,$2,$3,$4,$5,$6,'hour',100,200,0,50,200,$7,$8)`,
          [lid, id, w, kind, desc, qty, extra.brand ?? null, extra.condition ?? null],
        )
      }
      return id
    }
    const at = (mins) => new Date(Date.now() + mins * 60000).toISOString()
    const add = (path, b, u, o = {}) => send(path, b, u, o)
    const asset = async (u, state = 'clean') => {
      const id = randomUUID()
      assets.push(id)
      await q.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/jpeg',10,'x',$4)`,
        [id, u.p, 'ek/' + id, state],
      )
      return id
    }
    const vOf = async (id) => (await wrow(id)).version
    const post = (id, how, b, u, match, o = {}) => send(`/${id}/${how}`, b, u, { match, ...o })
    // QC reviewers are roles with a department; ours is made later, so first see whether any exists.
    const reviewers = async () =>
      (
        await q.query(`select count(*)::int n from role ro where ro.active AND ro.department IS NOT NULL
 AND exists(select 1 from grant_rule g where g.role=ro.id AND g.active AND g.operation='post_work_orders_id_qc')`)
      ).rows[0].n

    // ---------- assign ----------
    const wP = await work(jA, 'pending'),
      wClosed = await work(jA, 'completed'),
      wOther = await work(jB, 'pending')
    const pid = (await wrow(wP)).version
    assert.equal(pid, 1)
    const asg = (id, b, u = ops, match = 1, o = {}) => post(id, 'assign', b, u, match, o)
    assert.equal((await asg(wP, { workshop: W1 }, null)).status, 401)
    for (const bad of [
      [],
      {},
      { workshop: W1, extra: 1 },
      { workshop: 'x' },
      { workshop: W1, reason: ' ' },
      { workshop: W1, reason: 5 },
    ])
      assert.equal((await asg(wP, bad)).status, 400, JSON.stringify(bad))
    assert.equal((await asg(wP, { workshop: W1 }, ops, null)).status, 400)
    assert.equal((await asg(wP, { workshop: W1 }, ops, 1, { nokey: true })).status, 400)
    assert.equal((await asg('nope', { workshop: W1 })).status, 400)
    for (const u of [nobody, owner, reader])
      assert.equal((await asg(wP, { workshop: W1 }, u)).status, 403)
    await refuse2(await asg(wOther, { workshop: W1 }, lim), 404, 'NOT_FOUND')
    await refuse2(await asg(randomUUID(), { workshop: W1 }, ops), 404, 'NOT_FOUND')
    await refuse2(await asg(wP, { workshop: W1 }, ops, 7), 412, 'STALE_VERSION')
    await refuse2(await asg(wClosed, { workshop: W1 }), 409, 'WORK_CLOSED')
    for (const w of [Wsup, Wdead, randomUUID()])
      await refuse2(await asg(wP, { workshop: w }), 422, 'INVALID_WORKSHOP')
    const k1 = randomUUID()
    const a1 = await asg(wP, { workshop: W1, reason: 'Closest bay' }, ops, 1, { key: k1 })
    assert.equal(a1.status, 200)
    assert.equal(a1.headers.get('etag'), '"2"')
    const arec = await g(a1)
    assert.deepEqual([arec.id, arec.version, arec.state], [wP, 2, 'pending'])
    assert.deepEqual(
      await g(await asg(wP, { workshop: W1, reason: 'Closest bay' }, ops, 1, { key: k1 })),
      arec,
    )
    assert.equal((await wrow(wP)).workshop, W1)
    await refuse2(await asg(wP, { workshop: W1 }, ops, 2), 409, 'SAME_WORKSHOP')
    // Moving to another workshop frees bookings made at the first one only.
    const bFuture = await book(wP, R1, 60, 120),
      bBegun = await book(wP, R1, -30, 30),
      bKeep = await book(wP, R2, 200, 260)
    const a2 = await asg(wP, { workshop: W2 }, ops, 2)
    assert.equal(a2.status, 200)
    assert.equal((await g(a2)).version, 3)
    assert.deepEqual(
      [(await rsv(bFuture)).state, (await rsv(bBegun)).state, (await rsv(bKeep)).state],
      ['cancelled', 'released', 'booked'],
    )
    const aud = (
      await q.query(
        `select before_data,after_data,reason from audit_event where action='work_order_assign' and target=$1 order by occurred`,
        [wP],
      )
    ).rows
    assert.deepEqual(
      aud.map((r) => r.before_data.workshop),
      [null, W1],
    )
    assert.deepEqual(
      aud.map((r) => r.after_data.reservations_freed),
      [0, 2],
    )
    assert.equal(aud[0].reason, 'Closest bay')
    assert.equal((await asg(wP, { workshop: W1 }, sup, 3)).status, 200)

    // ---------- feedback ----------
    const wF = await work(jA, 'in_progress')
    await q.query('update work_order set workshop=$2 where id=$1', [wF, W1])
    const wNoShop = await work(jA, 'in_progress')
    const fb = (id, b, u = tech, match = 1, o = {}) => post(id, 'feedback', b, u, match, o)
    const fbody = async (o = {}) => ({
      workshop: W1,
      findings: 'Rust on the sub-frame',
      recommendations: 'Replace it',
      ...o,
    })
    assert.equal((await fb(wF, await fbody(), null)).status, 401)
    for (const bad of [
      [],
      {},
      { ...(await fbody()), extra: 1 },
      await fbody({ findings: ' ' }),
      await fbody({ workshop: undefined }),
      await fbody({ recommendations: ' ' }),
      await fbody({ evidence: 'x' }),
      await fbody({ evidence: ['x'] }),
      await fbody({ evidence: [W1, W1] }),
    ])
      assert.equal((await fb(wF, bad)).status, 400, JSON.stringify(bad))
    assert.equal((await fb(wF, await fbody(), tech, null)).status, 400)
    for (const u of [nobody, owner]) assert.equal((await fb(wF, await fbody(), u)).status, 403)
    await refuse2(await fb(wOther, await fbody()), 404, 'NOT_FOUND')
    await refuse2(await fb(wF, await fbody(), tech, 9), 412, 'STALE_VERSION')
    for (const w of [Wsup, Wdead, randomUUID()])
      await refuse2(await fb(wF, await fbody({ workshop: w })), 422, 'INVALID_WORKSHOP')
    await refuse2(await fb(wF, await fbody({ workshop: W2 })), 422, 'WORKSHOP_MISMATCH')
    await refuse2(await fb(wNoShop, await fbody()), 422, 'WORKSHOP_MISMATCH')
    for (const ev of [await asset(tech, 'quarantined'), await asset(ops), randomUUID()])
      await refuse2(await fb(wF, await fbody({ evidence: [ev] })), 422, 'INVALID_EVIDENCE')
    assert.equal(
      (await q.query('select count(*)::int n from internal_feedback where work=$1', [wF])).rows[0].n,
      0,
    )
    const ev1 = await asset(tech)
    const fk = randomUUID(),
      fbd = await fbody({ evidence: [ev1] })
    const f1 = await fb(wF, fbd, tech, 1, { key: fk })
    assert.equal(f1.status, 200)
    const frec = await g(f1)
    feeds.push(frec.id)
    assert.deepEqual([frec.version, frec.state, frec.related], [1, 'recorded', [wF]])
    assert.deepEqual(await g(await fb(wF, fbd, tech, 1, { key: fk })), frec)
    assert.equal((await wrow(wF)).version, 1)
    const fr = (await q.query('select * from internal_feedback where id=$1', [frec.id])).rows[0]
    assert.deepEqual(
      [fr.work, fr.workshop, fr.author, fr.findings, fr.recommendations],
      [wF, W1, tech.id, 'Rust on the sub-frame', 'Replace it'],
    )
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from attachment where asset=$1 and target_type='internal_feedback' and target=$2`,
          [ev1, frec.id],
        )
      ).rows[0].n,
      1,
    )
    await refuse2(await fb(wF, await fbody({ evidence: [ev1] })), 422, 'INVALID_EVIDENCE')
    const f2 = await g(await fb(wF, { workshop: W1, findings: 'Second note' }, sup))
    const f3 = await g(await fb(wF, { workshop: W1, findings: 'Third note' }, tech))
    feeds.push(f2.id, f3.id)
    // Reading feedback is for designated readers only.
    const fl = (id, qs = '', u = reader) => get(`/${id}/feedback${qs}`, u)
    const first = await g(await fl(wF))
    assert.deepEqual(first.items.map((i) => i.id).sort(), [frec.id, f2.id, f3.id].sort())
    const one = first.items.find((i) => i.id === frec.id)
    assert.deepEqual(Object.keys(one).sort(), [
      'author',
      'created_at',
      'findings',
      'id',
      'recommendations',
      'recorded',
      'updated_at',
      'version',
      'work',
      'workshop',
    ])
    assert.ok(!('recommendations' in first.items.find((i) => i.id === f2.id)))
    assert.equal((await fl(wF, '', null)).status, 401)
    for (const u of [nobody, owner, tech]) assert.equal((await fl(wF, '', u)).status, 403)
    await refuse2(await fl(randomUUID()), 404, 'NOT_FOUND')
    await refuse2(await fl(wF, '', mgr), 404, 'NOT_FOUND')
    assert.equal((await fl('nope')).status, 400)
    assert.equal(
      (await g(await fl(wF, `?state=in_progress&job=${jA.id}&workshop=${W1}`))).items.length,
      3,
    )
    assert.equal((await g(await fl(wF, '?state=completed'))).items.length, 0)
    assert.equal((await g(await fl(wF, `?job=${jB.id}`))).items.length, 0)
    for (const qs of [
      '?state=open',
      '?job=x',
      '?item=x',
      '?foo=1',
      '?limit=0',
      '?updated_after=x',
      '?cursor=zz',
    ])
      assert.equal((await fl(wF, qs)).status, 400, qs)
    const seen = []
    let cursor = ''
    for (let n = 0; n < 6; n++) {
      const page = await g(await fl(wF, `?limit=1${cursor}`))
      seen.push(...page.items.map((i) => i.id))
      if (!page.next_cursor) break
      cursor = `&cursor=${encodeURIComponent(page.next_cursor)}`
    }
    assert.deepEqual([...seen].sort(), [frec.id, f2.id, f3.id].sort())
    const p1 = await g(await fl(wF, '?limit=1'))
    assert.equal(
      (await fl(wF, `?limit=1&state=in_progress&cursor=${encodeURIComponent(p1.next_cursor)}`)).status,
      400,
    )

    // ---------- specification ----------
    const wS = await work(jA, 'authorized'),
      wSP = await work(jA, 'pending')
    await quote(jA, wS, {
      lines: [
        ['labor', 'Brake job', 1.5, {}],
        ['part', 'Brake pads', 2, { brand: 'Brembo', condition: 'new' }],
        ['fee', 'Company fee', 1, {}],
      ],
    })
    await quote(jA, wS, { state: 'published', lines: [['labor', 'Not yet accepted', 1, {}]] })
    await quote(jA, wSP, { lines: [['labor', 'Pending work', 1, {}]] })
    const sp = (id, qs = '', u = tech) => get(`/${id}/specification${qs}`, u)
    const sres = await g(await sp(wS))
    assert.deepEqual(sres.items.map((i) => i.description).sort(), ['Brake job', 'Brake pads'])
    const pads = sres.items.find((i) => i.description === 'Brake pads')
    assert.deepEqual(Object.keys(pads).sort(), [
      'brand',
      'condition',
      'description',
      'id',
      'qty',
      'unit',
      'work',
    ])
    assert.deepEqual(
      [pads.qty, pads.unit, pads.brand, pads.condition, pads.work],
      [2, 'hour', 'Brembo', 'new', wS],
    )
    const jobLine = sres.items.find((i) => i.description === 'Brake job')
    assert.deepEqual(
      [jobLine.qty, 'brand' in jobLine, 'condition' in jobLine, 'part' in jobLine],
      [1.5, false, false, false],
    )
    assert.equal((await g(await sp(wS, '', sup))).items.length, 2)
    assert.equal((await g(await sp(wS, '', spec))).items.length, 2)
    await refuse2(await sp(wSP), 409, 'NOT_AUTHORIZED')
    await refuse2(await sp(wOther), 404, 'NOT_FOUND')
    await refuse2(await sp(randomUUID()), 404, 'NOT_FOUND')
    assert.equal((await sp(wS, '', null)).status, 401)
    for (const u of [nobody, owner, reader]) assert.equal((await sp(wS, '', u)).status, 403)
    assert.equal((await sp('nope')).status, 400)
    for (const qs of ['?foo=1', '?limit=0', '?updated_after=x', '?cursor=zz'])
      assert.equal((await sp(wS, qs)).status, 400, qs)
    const sp1 = await g(await sp(wS, '?limit=1'))
    assert.equal(sp1.items.length, 1)
    const sp2 = await g(await sp(wS, `?limit=1&cursor=${encodeURIComponent(sp1.next_cursor)}`))
    assert.deepEqual([sp1.items[0].id, sp2.items[0].id].sort(), sres.items.map((i) => i.id).sort())
    assert.equal(sp2.next_cursor, undefined)

    // ---------- transition ----------
    const tr = (id, b, u = ops, match, o = {}) => post(id, 'transition', b, u, match ?? undefined, o)
    const wT = await work(jA, 'pending')
    assert.equal((await tr(wT, { event: 'authorize' }, null, 1)).status, 401)
    for (const bad of [
      [],
      {},
      { event: 'jump' },
      { event: 'cancel' },
      { event: 'cancel', reason: ' ' },
      { event: 'start', extra: 1 },
      { event: 'start', evidence: [W1, W1] },
      { event: 'start', evidence: ['x'] },
      { event: 'start', reason: 5 },
    ])
      assert.equal((await tr(wT, bad, ops, 1)).status, 400, JSON.stringify(bad))
    assert.equal((await tr(wT, { event: 'authorize' }, ops, undefined)).status, 400)
    assert.equal((await tr(wT, { event: 'authorize' }, ops, 1, { nokey: true })).status, 400)
    assert.equal((await tr('nope', { event: 'authorize' }, ops, 1)).status, 400)
    for (const u of [nobody, owner, reader])
      assert.equal((await tr(wT, { event: 'authorize' }, u, 1)).status, 403)
    await refuse2(await tr(wOther, { event: 'start' }, lim, 1), 404, 'NOT_FOUND')
    await refuse2(await tr(randomUUID(), { event: 'authorize' }, ops, 1), 404, 'NOT_FOUND')
    await refuse2(await tr(wT, { event: 'authorize' }, ops, 5), 412, 'STALE_VERSION')
    await refuse2(await tr(wT, { event: 'start' }, ops, 1), 409, 'INVALID_TRANSITION')
    await refuse2(await tr(wT, { event: 'complete' }, ops, 1), 409, 'INVALID_TRANSITION')
    // Authorizing commits the company, so a narrow grant is not enough.
    await refuse2(await tr(wT, { event: 'authorize' }, tech, 1), 403, 'EVENT_NOT_ALLOWED')
    await refuse2(await tr(wT, { event: 'cancel', reason: 'x' }, tech, 1), 403, 'EVENT_NOT_ALLOWED')
    // Exact scope: an accepted quotation must cover it.
    await refuse2(await tr(wT, { event: 'authorize' }, ops, 1), 409, 'SCOPE_NOT_ACCEPTED')
    await quote(jA, wT, { state: 'published' })
    await refuse2(await tr(wT, { event: 'authorize' }, ops, 1), 409, 'SCOPE_NOT_ACCEPTED')
    await quote(jA, wT)
    // Holds block it until cleared.
    const hold = randomUUID()
    holds.push(hold)
    const reqOf = (await q.query('select request from job where id=$1', [jA.id])).rows[0].request
    await q.query(
      `insert into job_hold(id,request,job,work,department,reason,next_action,opened) values($1,$2,$3,$4,$5,'hold','look',now())`,
      [hold, reqOf, jA.id, wT, dept],
    )
    await refuse2(await tr(wT, { event: 'authorize' }, ops, 1), 409, 'ON_HOLD')
    await q.query('update job_hold set cleared=now() where id=$1', [hold])
    const tk = randomUUID()
    const t1 = await tr(wT, { event: 'authorize' }, ops, 1, { key: tk })
    assert.equal(t1.status, 200)
    assert.equal(t1.headers.get('etag'), '"2"')
    const trec = await g(t1)
    assert.deepEqual([trec.id, trec.version, trec.state, trec.related], [wT, 2, 'authorized', [jA.id]])
    assert.deepEqual(await g(await tr(wT, { event: 'authorize' }, ops, 1, { key: tk })), trec)
    await refuse2(await tr(wT, { event: 'authorize' }, ops, 2), 409, 'INVALID_TRANSITION')
    // Starting needs a workshop and a hold-free job.
    await refuse2(await tr(wT, { event: 'start' }, tech, 2), 409, 'NO_WORKSHOP')
    await q.query('update work_order set workshop=$2 where id=$1', [wT, W1])
    const hold2 = randomUUID()
    holds.push(hold2)
    await q.query(
      `insert into job_hold(id,request,job,department,reason,next_action,opened) values($1,$2,$3,$4,'hold','look',now())`,
      [hold2, reqOf, jA.id, dept],
    )
    await refuse2(await tr(wT, { event: 'start' }, tech, 2), 409, 'ON_HOLD')
    await q.query('update job_hold set cleared=now() where id=$1', [hold2])
    const evS = await asset(tech)
    await refuse2(
      await tr(wT, { event: 'start', evidence: [await asset(tech, 'quarantined')] }, tech, 2),
      422,
      'INVALID_EVIDENCE',
    )
    const t2 = await g(await tr(wT, { event: 'start', evidence: [evS] }, tech, 2))
    assert.deepEqual([t2.version, t2.state], [3, 'in_progress'])
    assert.equal(
      (
        await q.query(
          `select count(*)::int n from attachment where asset=$1 and target_type='work_order' and target=$2`,
          [evS, wT],
        )
      ).rows[0].n,
      1,
    )
    // Completing needs tests that did not fail, and queues quality control.
    const resA = await book(wT, R1, 10, 70),
      resB = await book(wT, R1, -20, 20)
    const complete = (match = 3, u = tech, o = {}) => tr(wT, { event: 'complete', ...o }, u, match)
    await refuse2(await complete(), 409, 'TESTS_NOT_PASSED')
    const log = async (result, minsAgo) => {
      const id = randomUUID()
      await q.query(
        `insert into repair_log(id,work,technician,performed,tests,result,completed) values($1,$2,$3,'p','t',$4,now()-($5::int*interval '1 minute'))`,
        [id, wT, tech.id, result, minsAgo],
      )
      return id
    }
    await log('fail', 5)
    await refuse2(await complete(), 409, 'TESTS_NOT_PASSED')
    await log('pass', 20)
    await refuse2(await complete(), 409, 'TESTS_NOT_PASSED')
    await log('pass', 1)
    if ((await reviewers()) === 0) await refuse2(await complete(), 409, 'NO_REVIEWER')
    await q.query('update role set department=$1 where id=any($2)', [dept, qcRoles])
    await refuse2(await complete(3, tech, { evidence: [randomUUID()] }), 422, 'INVALID_EVIDENCE')
    const t3 = await complete()
    assert.equal(t3.status, 200)
    const crec = await g(t3)
    assert.deepEqual([crec.version, crec.state], [4, 'completed'])
    assert.equal(crec.related.length, 2)
    const task = (await q.query('select * from task where id=$1', [crec.related[1]])).rows[0]
    holds.push()
    assert.deepEqual(
      [task.kind, task.target_type, task.target, task.work, task.job, task.state],
      ['qc_review', 'work_order', wT, wT, jA.id, 'queued'],
    )
    assert.deepEqual([(await rsv(resA)).state, (await rsv(resB)).state], ['cancelled', 'released'])
    await refuse2(await tr(wT, { event: 'cancel', reason: 'x' }, ops, 4), 409, 'INVALID_TRANSITION')
    await refuse2(await tr(wT, { event: 'start' }, ops, 4), 409, 'INVALID_TRANSITION')
    // Stopping work: any open state, and a hold does not stop it.
    const wC = await work(jA, 'in_progress')
    const resC = await book(wC, R1, 100, 160)
    const hold3 = randomUUID()
    holds.push(hold3)
    await q.query(
      `insert into job_hold(id,request,job,work,department,reason,next_action,opened) values($1,$2,$3,$4,$5,'hold','look',now())`,
      [hold3, reqOf, jA.id, wC, dept],
    )
    const c1 = await tr(
      wC,
      { event: 'cancel', reason: 'Customer withdrew', evidence: [await asset(ops)] },
      ops,
      1,
    )
    assert.equal(c1.status, 200)
    assert.deepEqual(
      [(await g(c1)).state, (await rsv(resC)).state, (await wrow(wC)).state],
      ['cancelled', 'cancelled', 'cancelled'],
    )
    const caud = (
      await q.query(
        `select reason,before_data,after_data from audit_event where action='work_order_cancel' and target=$1`,
        [wC],
      )
    ).rows
    assert.deepEqual(
      [caud[0].reason, caud[0].before_data.state, caud[0].after_data.reservations_freed],
      ['Customer withdrew', 'in_progress', 1],
    )
    const wC2 = await work(jA, 'pending')
    assert.equal((await tr(wC2, { event: 'cancel', reason: 'Declined' }, sup, 1)).status, 200)
    await refuse2(await tr(wC2, { event: 'cancel', reason: 'Again' }, sup, 2), 409, 'INVALID_TRANSITION')
    // A closed job takes no new events.
    const jClosed = await job({ coordinator: tech.id, state: 'closed' })
    const wJ = await work(jClosed, 'authorized')
    await q.query('update work_order set workshop=$2 where id=$1', [wJ, W1])
    await refuse2(await tr(wJ, { event: 'start' }, tech, 1), 409, 'JOB_NOT_OPEN')
    // BA-20: restricted feedback never appears in a customer or general response, only in the designated report
    const MARK = 'BA20-' + tag + '-restricted'
    const wM = await work(jA, 'in_progress')
    await q.query('update work_order set workshop=$2 where id=$1', [wM, W1])
    await q.query('update job set owner=$1 where id=$2', [owner.id, jA.id])
    await q.query('update request set owner=$1 where id=$2', [owner.id, jA.req])
    const fm = await fb(wM, {
      workshop: W1,
      findings: MARK + ' findings',
      recommendations: MARK + ' advice',
    })
    assert.equal(fm.status, 200)
    feeds.push((await g(fm)).id)
    const api = (await app.getUrl()) + '/api/v1'
    const surface = async (path, u) => {
      const r = await fetch(api + path, { headers: { authorization: 'Bearer ' + u.token } })
      return [r.status, await r.text()]
    }
    let reached = 0
    for (const path of [
      '/me/jobs',
      '/me/requests',
      '/me/notifications',
      `/jobs/${jA.id}/timeline`,
      `/jobs/${jA.id}/documents`,
      `/jobs/${jA.id}/service-report`,
      `/jobs/${jA.id}/warranties`,
      `/jobs/${jA.id}/callback-window`,
    ]) {
      const [status, text] = await surface(path, owner)
      if (status === 200) reached++
      assert.ok(!text.includes(MARK), 'the owner is shown the marker at ' + path)
    }
    assert.ok(reached >= 4, 'the sweep must reach real customer answers, reached ' + reached)
    // Staff who may read work orders see the order, not its private feedback
    const viewer = await account('staff', [
      ['get_work_orders', 'organization'],
      ['get_work_orders_id', 'organization'],
    ])
    for (const path of [`/${wM}`, `?job=${jA.id}`]) {
      const r = await get(path, viewer)
      assert.equal(r.status, 200, path)
      assert.ok(!(await r.text()).includes(MARK), 'the work order answer shows the marker at ' + path)
    }
    // Only the designated report carries it
    assert.ok(JSON.stringify(await g(await fl(wM))).includes(MARK))
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    const run0 = (sql, p) => q.query(sql, p).catch(() => {})
    await run0(
      'delete from attachment where target in (select id from work_order where job in (select id from job where request in (select id from request where vehicle=any($1))))',
      [L.vehicles],
    )
    await run0('delete from attachment where target=any($1)', [feeds])
    await run0('delete from internal_feedback where work=any($1)', [L.works])
    await run0('delete from task where work=any($1)', [L.works])
    await run0('delete from job_hold where id=any($1)', [holds])
    await run0('delete from repair_log where work=any($1)', [L.works])
    await run0('delete from reservation where work=any($1)', [L.works])
    await run0('delete from quote_line where work=any($1)', [L.works])
    await run0('delete from quotation where id=any($1)', [quotes])
    await run0('delete from resource where id=any($1)', [rsrc])
    const jobs = `(select id from job where request in (select id from request where vehicle=any($1)))`
    await run(`delete from audit_event where target in (select id from dispatch where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from reservation where resource=any($1)', [resources])
    await run('delete from resource where id=any($1)', [resources])
    await run('delete from audit_event where actor=any($1)', [made])
    await run('delete from task where id=any($1)', [L.tasks])
    await run(`delete from signature where handover in (select id from handover where job in ${jobs})`, [
      L.vehicles,
    ])
    await run('delete from tracking where vehicle=any($1)', [L.vehicles])
    await run('delete from location_authority where vehicle=any($1)', [L.vehicles])
    await run(`delete from attachment where target in (select id from handover where job in ${jobs})`, [
      L.vehicles,
    ])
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
    await run('delete from audit_event where target in (select id from request where vehicle=any($1))', [
      L.vehicles,
    ])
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
})
