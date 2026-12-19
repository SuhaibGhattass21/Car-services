require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')

test(
  'emergency questionnaire: a guest sees the forms of their own open emergency request',
  { timeout: 60000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'em' + randomUUID().slice(0, 8)
    const L = { lookups: [], templates: [], policies: [], services: [], requests: [], questions: [] }
    let app
    const lookup = async (family) => {
      const id = randomUUID()
      L.lookups.push(id)
      await q.query(
        `insert into lookup(id,family,code,label_en,label_ar,active) values($1,$2,$3,'x','x',true)`,
        [id, family, 'c' + id.slice(0, 8)],
      )
      return id
    }
    const template = async (kind, state = 'published') => {
      const id = randomUUID()
      L.templates.push(id)
      await q.query(
        `insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}',$4)`,
        [id, kind, 't' + id.slice(0, 8), state],
      )
      return id
    }
    const question = async (tpl, n, o = {}) => {
      const id = randomUUID()
      L.questions.push(id)
      await q.query(
        `insert into question(id,template,code,position,label_en,label_ar,kind,required,options,critical) values($1,$2,$3,$4,'q','س',$5,$6,$7,true)`,
        [
          id,
          tpl,
          'q' + n + id.slice(0, 4),
          n,
          o.kind ?? 'text',
          o.required ?? false,
          o.options ? JSON.stringify(o.options) : null,
        ],
      )
      return id
    }
    let cat, vehicle
    const service = async (intakeState = 'published') => {
      const id = randomUUID()
      L.services.push(id)
      const intake = await template('intake', intakeState)
      const pol = randomUUID()
      L.policies.push(pol)
      await q.query(
        `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','approved')`,
        [pol, 'f' + pol.slice(0, 8)],
      )
      await q.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'T','T','d','d','emergency','["roadside"]','review',$4,$5,$6,$7,true)`,
        [id, 's' + id.slice(0, 8), cat, await template('workflow'), intake, await template('qc'), pol],
      )
      return { id, intake }
    }
    const request = async (items, o = {}) => {
      const id = randomUUID()
      L.requests.push(id)
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,NULL,'+201000000002','G','otp',$3,'app',$4,false,'x','addr','undecided',$5)`,
        [
          id,
          'R' + randomUUID().slice(0, 12),
          vehicle,
          o.priority ?? 'emergency',
          o.state ?? 'submitted',
        ],
      )
      for (const s of items)
        await q.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
          randomUUID(),
          id,
          s,
        ])
      return id
    }
    try {
      await q.connect()
      cat = await lookup('category')
      const make = await lookup('make'),
        model = await lookup('model')
      vehicle = randomUUID()
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
        [vehicle, make, model, tag],
      )
      const a = await service(),
        b = await service(),
        draft = await service('draft')
      const qa = [
        await question(a.intake, 1, { required: true }),
        await question(a.intake, 2, { kind: 'choice', options: ['x', 'y'] }),
      ]
      const qb = [await question(b.intake, 1)]
      await question(draft.intake, 1)
      const one = await request([a.id]),
        two = await request([a.id, b.id]),
        noItems = await request([]),
        withDraft = await request([draft.id]),
        sched = await request([a.id], { priority: 'scheduled' }),
        dead = await request([a.id], { state: 'cancelled' }),
        declined = await request([a.id], { state: 'declined' })
      const caps = {
        'cap-one': one,
        'cap-two': two,
        'cap-none': noItems,
        'cap-draft': withDraft,
        'cap-sched': sched,
        'cap-dead': dead,
        'cap-dec': declined,
      }
      app = await createApp({
        capabilities: {
          async resolve(t) {
            return caps[t] ? { request: caps[t] } : null
          },
        },
      })
      await app.listen(0, '127.0.0.1')
      const base = (await app.getUrl()) + '/api/v1/emergency/'
      const get = (id, cap, qs = '') =>
        fetch(base + id + '/questionnaire' + qs, { headers: cap ? { 'x-request-capability': cap } : {} })

      // Authentication and confinement.
      assert.equal((await get(one)).status, 401, 'no capability')
      assert.equal((await get(one, 'nonsense')).status, 401, 'unknown capability')
      assert.equal((await get(one, 'cap-two')).status, 404, 'a capability for another request')
      assert.equal((await get(randomUUID(), 'cap-one')).status, 404)
      assert.equal((await get('not-a-uuid', 'cap-one')).status, 400)
      assert.equal((await get(one, 'cap-one', '?limit=0')).status, 400)
      assert.equal((await get(one, 'cap-one', '?cursor=zzz')).status, 400)
      assert.equal((await get(sched, 'cap-sched')).status, 404, 'not an emergency')
      assert.equal((await get(dead, 'cap-dead')).status, 404, 'cancelled')
      assert.equal((await get(declined, 'cap-dec')).status, 404, 'declined')

      // Content and shape.
      const r = await get(one, 'cap-one')
      assert.equal(r.status, 200)
      assert.equal(r.headers.get('cache-control'), 'no-store')
      const body = await r.json()
      assert.deepEqual(body.items.map((x) => x.id).sort(), [...qa].sort())
      assert.equal(body.next_cursor, undefined)
      const choice = body.items.find((x) => x.kind === 'choice')
      assert.deepEqual(Object.keys(choice).sort(), [
        'code',
        'id',
        'kind',
        'label_ar',
        'label_en',
        'options',
        'required',
      ])
      assert.deepEqual(choice.options, ['x', 'y'])
      const text = body.items.find((x) => x.kind === 'text')
      assert.equal(text.required, true)
      assert.equal('options' in text, false)
      assert.equal('critical' in text, false, 'critical is never exposed')

      // Two services give both forms. A draft form or no items give an empty list.
      const both = await (await get(two, 'cap-two')).json()
      assert.deepEqual(both.items.map((x) => x.id).sort(), [...qa, ...qb].sort())
      assert.deepEqual((await (await get(noItems, 'cap-none')).json()).items, [])
      assert.deepEqual((await (await get(withDraft, 'cap-draft')).json()).items, [])

      // Paging walks every question once, and the cursor belongs to its request.
      const seen = []
      let cursor
      for (let i = 0; i < 5; i++) {
        const pg = await (
          await get(two, 'cap-two', '?limit=2' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''))
        ).json()
        seen.push(...pg.items.map((x) => x.id))
        cursor = pg.next_cursor
        if (!cursor) break
      }
      assert.deepEqual(seen.sort(), [...qa, ...qb].sort())
      const first = await (await get(two, 'cap-two', '?limit=1')).json()
      assert.ok(first.next_cursor)
      assert.equal(
        (await get(one, 'cap-one', '?limit=1&cursor=' + encodeURIComponent(first.next_cursor))).status,
        400,
      )
      assert.equal((await get(two, 'cap-two', '?updated_after=2999-01-01T00:00:00Z')).status, 200)
      assert.deepEqual(
        (await (await get(two, 'cap-two', '?updated_after=2999-01-01T00:00:00Z')).json()).items,
        [],
      )
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from request_item where request=any($1)', [L.requests])
      await run('delete from request where id=any($1)', [L.requests])
      await run('delete from vehicle where id=$1', [vehicle])
      await run('delete from service where id=any($1)', [L.services])
      await run('delete from question where id=any($1)', [L.questions])
      await run('delete from template where id=any($1)', [L.templates])
      await run('delete from policy where id=any($1)', [L.policies])
      await run('delete from lookup where id=any($1)', [L.lookups])
      await q.end().catch(() => {})
    }
  },
)
