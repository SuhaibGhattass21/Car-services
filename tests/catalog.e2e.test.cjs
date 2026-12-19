require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')

test(
  'catalog: only fully configured services are offered, and only to vehicles they fit',
  { timeout: 60000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'ct' + randomUUID().slice(0, 8),
      lookups = [],
      templates = [],
      policies = [],
      services = []
    let app
    const lookup = async (family, active = true) => {
      const id = randomUUID()
      lookups.push(id)
      await q.query(
        `insert into lookup(id,family,code,label_en,label_ar,active) values($1,$2,$3,'x','x',$4)`,
        [id, family, 'c' + id.slice(0, 8), active],
      )
      return id
    }
    const template = async (kind, state = 'published') => {
      const id = randomUUID()
      templates.push(id)
      await q.query(
        `insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}',$4)`,
        [id, kind, 't' + id.slice(0, 8), state],
      )
      return id
    }
    const policy = async (state = 'approved') => {
      const id = randomUUID()
      policies.push(id)
      await q.query(
        `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}',$3)`,
        [id, 'f' + id.slice(0, 8), state],
      )
      return id
    }
    try {
      await q.connect()
      const cat = await lookup('category'),
        deadCat = await lookup('category', false),
        make1 = await lookup('make'),
        make2 = await lookup('make'),
        model1 = await lookup('model'),
        model2 = await lookup('model')
      const ok = async (o = {}) => {
        const id = randomUUID()
        services.push(id)
        const t = {
          workflow: await template('workflow'),
          intake: await template('intake'),
          qc: await template('qc'),
          ...(o.templates ?? {}),
        }
        await q.query(
          `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,low,high,minutes,workflow,intake,diagnosis,qc,pricing,active)
 values($1,$2,1,$3,'Tow','سحب','Tow it','سحبها','emergency','["pickup","roadside"]',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            id,
            's' + id.slice(0, 8),
            o.category ?? cat,
            o.mode ?? 'fixed',
            o.low ?? null,
            o.high ?? null,
            o.minutes ?? null,
            t.workflow,
            t.intake,
            o.diagnosis ?? null,
            t.qc,
            o.pricing ?? (await policy()),
            o.active ?? true,
          ],
        )
        return { id, intake: t.intake }
      }
      const elig = (service, make, model, from, to) =>
        q.query(
          `insert into eligibility(id,service,make,model,from_year,to_year) values($1,$2,$3,$4,$5,$6)`,
          [randomUUID(), service, make, model ?? null, from ?? null, to ?? null],
        )
      const A = await ok({ mode: 'range', low: 5000, high: 9000, minutes: 45 }),
        B = await ok(),
        C = await ok(),
        J = await ok({ diagnosis: await template('diagnosis') })
      const hidden = {
        draftIntake: await ok(),
        draftPolicy: await ok({ pricing: await policy('draft') }),
        inactive: await ok({ active: false }),
        deadCategory: await ok({ category: deadCat }),
        retiredQc: await ok({ templates: { qc: await template('qc', 'retired') } }),
        draftDiagnosis: await ok({ diagnosis: await template('diagnosis', 'draft') }),
      }
      await q.query(`update template set state='draft' where id=$1`, [hidden.draftIntake.intake])
      for (const s of [A, B, J, ...Object.values(hidden)]) await elig(s.id, make1, null, null, null)
      await q.query(`delete from eligibility where service=$1`, [B.id])
      await elig(B.id, make1, model1, 2015, 2020)
      // C has no eligibility at all.
      const questions = async (intake) => {
        const out = []
        for (const [i, [kind, extra]] of [
          ['text', {}],
          ['choice', { options: ['yes', 'no'] }],
          ['boolean', { condition: { when: 'q1', equals: 'yes' } }],
        ].entries()) {
          const id = randomUUID()
          out.push(id)
          await q.query(
            `insert into question(id,template,code,position,label_en,label_ar,kind,required,options,condition,critical) values($1,$2,$3,$4,'q','س',$5,$6,$7,$8,true)`,
            [
              id,
              intake,
              'q' + i,
              i,
              kind,
              i === 0,
              extra.options ? JSON.stringify(extra.options) : null,
              extra.condition ? JSON.stringify(extra.condition) : null,
            ],
          )
        }
        return out
      }
      const qA = await questions(A.intake)
      await questions(hidden.draftIntake.intake)
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const url = (await app.getUrl()) + '/api/v1/catalog'
      const call = (s) => fetch(url + s)
      const mine = new Set([A, B, C, J, ...Object.values(hidden)].map((s) => s.id))
      const ids = async (qs = '') => {
        const seen = []
        let cursor
        do {
          const r = await call('?limit=2' + qs + (cursor ? '&cursor=' + cursor : ''))
          assert.equal(r.status, 200)
          const page = await r.json()
          seen.push(...page.items.map((i) => i.id))
          cursor = page.next_cursor
        } while (cursor)
        assert.equal(new Set(seen).size, seen.length)
        return seen.filter((i) => mine.has(i)).sort()
      }
      const want = (...s) => s.map((x) => x.id).sort()

      // Input is strict.
      for (const qs of [
        '?limit=0',
        '?x=1',
        '?make=zz',
        '?model=' + model1,
        '?year=2020',
        '?make=' + make1 + '&year=abc',
        '?make=' + make1 + '&year=20201',
        '?cursor=zz',
        '?updated_after=today',
      ])
        assert.equal((await call(qs)).status, 400, qs)

      // Without a vehicle, every enabled service is listed. Anything unready is not.
      assert.deepEqual(await ids(), want(A, B, C, J))
      for (const [name, s] of Object.entries(hidden)) assert.ok(!(await ids()).includes(s.id), name)
      // With a vehicle, only services that fit it.
      assert.deepEqual(await ids('&make=' + make1), want(A, B, J))
      assert.deepEqual(await ids('&make=' + make2), [])
      assert.deepEqual(await ids('&make=' + make1 + '&model=' + model1), want(A, B, J))
      assert.deepEqual(await ids('&make=' + make1 + '&model=' + model2), want(A, J))
      assert.deepEqual(await ids('&make=' + make1 + '&year=2018'), want(A, B, J))
      assert.deepEqual(await ids('&make=' + make1 + '&year=2010'), want(A, J))
      assert.deepEqual(await ids('&make=' + make1 + '&model=' + model1 + '&year=2021'), want(A, J))
      assert.deepEqual(await ids('&make=' + make1 + '&model=' + model1 + '&year=2020'), want(A, B, J))

      // Shape. Public cache, exact fields, integers, nothing internal.
      let r = await call('?limit=100&make=' + make1)
      assert.equal(r.headers.get('cache-control'), 'public, max-age=60')
      const a = (await r.json()).items.find((i) => i.id === A.id)
      assert.deepEqual(Object.keys(a).sort(), [
        'category',
        'code',
        'description_ar',
        'description_en',
        'high',
        'id',
        'intake',
        'low',
        'methods',
        'minutes',
        'name_ar',
        'name_en',
        'price_mode',
        'priority',
      ])
      assert.deepEqual(
        [a.low, a.high, a.minutes, a.price_mode, a.priority, a.intake],
        [5000, 9000, 45, 'range', 'emergency', A.intake],
      )
      assert.deepEqual(a.methods, ['pickup', 'roadside'])
      const b = (await (await call('?limit=100&make=' + make1)).json()).items.find((i) => i.id === B.id)
      for (const k of ['low', 'high', 'minutes']) assert.ok(!(k in b), k + ' omitted when unset')
      for (const k of ['active', 'workflow', 'qc', 'pricing', 'diagnosis', 'revision'])
        assert.ok(!(k in a), k + ' is internal')

      // Paging walks every row once and the cursor is bound to the vehicle.
      const c1 = (await (await call('?limit=1')).json()).next_cursor
      assert.equal((await call('?limit=1&make=' + make1 + '&cursor=' + c1)).status, 400)
      const t = (
        await q.query(
          `select to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') t from service where id=$1`,
          [C.id],
        )
      ).rows[0].t
      assert.ok(!(await ids('&updated_after=' + encodeURIComponent(t))).includes(C.id))

      // Questions of the published intake form.
      for (const s of [
        '/nope/questions',
        '/' + A.id + '/questions?limit=0',
        '/' + A.id + '/questions?x=1',
        '/' + A.id + '/questions?cursor=zz',
      ])
        assert.equal((await call(s)).status, 400, s)
      for (const s of [
        randomUUID(),
        hidden.draftIntake.id,
        hidden.draftPolicy.id,
        hidden.inactive.id,
        hidden.retiredQc.id,
      ])
        assert.equal((await call('/' + s + '/questions')).status, 404, s)
      r = await call('/' + A.id + '/questions')
      assert.equal(r.status, 200)
      assert.equal(r.headers.get('cache-control'), 'public, max-age=60')
      const qs = (await r.json()).items
      assert.deepEqual(qs.map((x) => x.id).sort(), [...qA].sort())
      const byCode = Object.fromEntries(qs.map((x) => [x.code, x]))
      assert.deepEqual(Object.keys(byCode.q0).sort(), [
        'code',
        'id',
        'kind',
        'label_ar',
        'label_en',
        'position',
        'required',
      ])
      assert.deepEqual(byCode.q1.options, ['yes', 'no'])
      assert.deepEqual(byCode.q2.condition, { when: 'q1', equals: 'yes' })
      assert.deepEqual([byCode.q0.required, byCode.q1.required, byCode.q2.position], [true, false, 2])
      for (const x of qs) assert.ok(!('critical' in x))
      const seen = []
      let cursor
      do {
        const p = await (
          await call('/' + A.id + '/questions?limit=2' + (cursor ? '&cursor=' + cursor : ''))
        ).json()
        seen.push(...p.items.map((i) => i.id))
        cursor = p.next_cursor
      } while (cursor)
      assert.deepEqual(seen.sort(), [...qA].sort())
      const cq = (await (await call('/' + A.id + '/questions?limit=1')).json()).next_cursor
      assert.equal(
        (await call('/' + B.id + '/questions?cursor=' + cq)).status,
        400,
        'cursor is bound to the service',
      )

      // A service stops being offered the moment it is switched off.
      await q.query(`update service set active=false where id=$1`, [A.id])
      assert.equal((await call('/' + A.id + '/questions')).status, 404)
      assert.ok(!(await ids()).includes(A.id))
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from eligibility where service=any($1)', [services])
      await run('delete from question where template=any($1)', [templates])
      await run('delete from service where id=any($1)', [services])
      await run('delete from template where id=any($1)', [templates])
      await run('delete from policy where id=any($1)', [policies])
      await run('delete from lookup where id=any($1)', [lookups])
      await q.end().catch(() => {})
    }
  },
)
