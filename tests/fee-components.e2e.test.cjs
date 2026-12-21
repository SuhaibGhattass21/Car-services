require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'fee components: staff read the disclosed charge items of an offer',
  { timeout: 120000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'fc' + randomBytes(4).toString('hex'),
      base = randomUUID(),
      other = randomUUID(),
      policy = randomUUID(),
      made = [],
      roles = [],
      L = {
        lookups: [],
        templates: [],
        services: [],
        vehicles: [],
        requests: [],
        tasks: [],
        offers: [],
        comps: [],
      }
    let app
    const account = async (kind, grants = [], dept = base) => {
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
          [randomUUID(), p],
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
      for (const d of [base, other])
        await q.query(
          `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
          [d, d.slice(0, 8) + tag],
        )
      const both = [
        ['get_fee_components', 'organization'],
        ['get_fee_components_id', 'organization'],
      ]
      const dept = (d) => [
        ['get_fee_components', 'department'],
        ['get_fee_components_id', 'department'],
      ]
      const ops = await account('staff', both),
        csA = await account('staff', dept(), base),
        csB = await account('staff', dept(), other),
        own = await account('staff', [
          ['get_fee_components', 'own'],
          ['get_fee_components_id', 'own'],
        ]),
        nobody = await account('staff'),
        cust = await account('customer')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/fee-components'
      const get = (path, u) =>
        fetch(url + path, { headers: u ? { authorization: 'Bearer ' + u.token } : {} })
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
      const service = async () => {
        const id = randomUUID(),
          [workflow, intake, qc] = L.templates
        L.services.push(id)
        await q.query(
          `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d','either','[]','review',$4,$5,$6,$7,true)`,
          [id, 's' + id.slice(0, 8), category, workflow, intake, qc, policy],
        )
        return id
      }
      const vehicle = randomUUID()
      L.vehicles.push(vehicle)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
        [vehicle, make, model, tag],
      )
      const request = async () => {
        const id = randomUUID()
        L.requests.push(id)
        await q.query(
          `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed')`,
          [id, 'R' + id.slice(0, 12), vehicle],
        )
        return id
      }
      const offer = async (req) => {
        const id = randomUUID()
        L.offers.push(id)
        await q.query(
          `insert into fee_offer(id,request,revision,purpose,fees,deposit,policy,proposed_by,state) values($1,$2,1,'initial',500,100,$3,$4,'draft')`,
          [id, req, policy, ops.staff],
        )
        return id
      }
      const comp = async (off, svc, amount, description = 'Call out') => {
        const id = randomUUID()
        L.comps.push(id)
        await q.query(
          `insert into fee_component(id,offer,service,description,amount) values($1,$2,$3,$4,$5)`,
          [id, off, svc, description, amount],
        )
        return id
      }
      const rA = await request(),
        rB = await request()
      const oA = await offer(rA),
        oB = await offer(rB)
      const s1 = await service()
      const c1 = await comp(oA, s1, 350, 'Call out'),
        c2 = await comp(oA, null, 150, 'Distance'),
        c3 = await comp(oB, null, 0, 'Waived')

      // Access.
      assert.equal((await get('')).status, 401)
      for (const u of [cust, nobody]) {
        assert.equal((await get('', u)).status, 403)
        assert.equal((await get('/' + c1, u)).status, 403)
      }
      assert.equal((await get('/nope', ops)).status, 400)
      assert.equal((await get('/' + randomUUID(), ops)).status, 404)
      for (const bad of ['?limit=0', '?offer=nope', '?service=nope', '?cursor=zzz', '?unknown=1'])
        assert.equal((await get(bad, ops)).status, 400, bad)

      // Shape and filters.
      const one = await get('/' + c1, ops)
      assert.equal(one.status, 200)
      assert.equal(one.headers.get('etag'), '"1"')
      assert.equal(one.headers.get('cache-control'), 'no-store')
      const rec = await one.json()
      assert.deepEqual(
        [rec.id, rec.offer, rec.service, rec.description, rec.amount],
        [c1, oA, s1, 'Call out', 350],
      )
      assert.equal(typeof rec.amount, 'number')
      const nos = await (await get('/' + c2, ops)).json()
      assert.equal(nos.service, undefined)
      const ids = async (qs, u = ops) => (await (await get(qs, u)).json()).items.map((i) => i.id).sort()
      assert.deepEqual(await ids('?offer=' + oA), [c1, c2].sort())
      assert.deepEqual(await ids('?offer=' + oB), [c3])
      assert.deepEqual(await ids(`?offer=${oA}&service=${s1}`), [c1])
      assert.deepEqual(await ids('?service=' + randomUUID()), [])
      assert.deepEqual(await ids('?updated_after=2999-01-01T00:00:00Z&offer=' + oA), [])
      const p1 = await (await get(`?limit=1&offer=${oA}`, ops)).json()
      assert.equal(p1.items.length, 1)
      assert.ok(p1.next_cursor)
      const p2 = await (
        await get(`?limit=1&offer=${oA}&cursor=${encodeURIComponent(p1.next_cursor)}`, ops)
      ).json()
      assert.deepEqual([...p1.items, ...p2.items].map((i) => i.id).sort(), [c1, c2].sort())
      assert.equal(p2.next_cursor, undefined)
      assert.equal(
        (await get(`?limit=1&offer=${oB}&cursor=${encodeURIComponent(p1.next_cursor)}`, ops)).status,
        400,
      )

      // Reach: a department sees only offers on requests it holds a task on.
      assert.deepEqual(await ids('?offer=' + oA, csA), [])
      assert.equal((await get('/' + c1, csA)).status, 404)
      const role = randomUUID()
      roles.push(role)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [role, 'tk' + tag])
      const task = async (req, department, owner = null) => {
        const id = randomUUID()
        L.tasks.push(id)
        await q.query(
          `insert into task(id,department,role,request,kind,target_type,target,owner,state) values($1,$2,$3,$4,'k','t',$5,$6,'queued')`,
          [id, department, role, req, randomUUID(), owner],
        )
      }
      await task(rA, base)
      assert.deepEqual(await ids('?offer=' + oA, csA), [c1, c2].sort())
      assert.deepEqual(await ids('?offer=' + oB, csA), [])
      assert.equal((await get('/' + c1, csA)).status, 200)
      assert.equal((await get('/' + c3, csA)).status, 404)
      assert.deepEqual(await ids('?offer=' + oA, csB), [])
      // Assigned reach is the task owner.
      assert.deepEqual(await ids('?offer=' + oB, own), [])
      await task(rB, other, own.staff)
      assert.deepEqual(await ids('?offer=' + oB, own), [c3])
      assert.equal((await get('/' + c1, own)).status, 404)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from fee_component where id=any($1)', [L.comps])
      await run('delete from fee_offer where id=any($1)', [L.offers])
      await run('delete from task where id=any($1)', [L.tasks])
      await run('delete from request where id=any($1)', [L.requests])
      await run('delete from vehicle where id=any($1)', [L.vehicles])
      await run('delete from service where id=any($1)', [L.services])
      await run('delete from template where id=any($1)', [L.templates])
      await run('delete from policy where id=$1', [policy])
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
  },
)
