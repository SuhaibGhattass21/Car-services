require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const {
  SignedCapabilities,
} = require('../dist/modules/identity/infrastructure/adapters/signed-capabilities.adapter')

test(
  'emergency: guest intake, phone proof and request-only capability',
  { timeout: 180000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'em' + randomBytes(4).toString('hex'),
      keys = [],
      sent = [],
      L = { lookups: [], templates: [], services: [], assets: [], requests: [] },
      policy = randomUUID()
    let app,
      failSend = false
    const phone = () => '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
    const lookup = async (family, parent = null, active = true) => {
      const id = randomUUID()
      L.lookups.push(id)
      await q.query(
        `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,'x','x',$5)`,
        [id, family, 'c' + id.slice(0, 8), parent, active],
      )
      return id
    }
    const service = async (priority = 'emergency', active = true) => {
      const id = randomUUID(),
        [workflow, intake, qc] = L.templates
      L.services.push(id)
      await q.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'n','n','d','d',$4,'[]','review',$5,$6,$7,$8,$9)`,
        [id, 's' + id.slice(0, 8), L.lookups[0], priority, workflow, intake, qc, policy, active],
      )
      return id
    }
    try {
      await q.connect()
      app = await createApp({
        codeSender: {
          send: async (to, code) => {
            if (failSend) throw new Error('provider down')
            sent.push({ to, code })
          },
        },
      })
      await app.listen(0, '127.0.0.1')
      const root = (await app.getUrl()) + '/api/v1/emergency'
      const call = (path, body, o = {}) => {
        const key = o.key ?? randomUUID()
        keys.push(key)
        return fetch(root + path, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(o.nokey ? {} : { 'idempotency-key': key }),
            ...(o.cap ? { 'x-request-capability': o.cap } : {}),
            ...(o.match !== undefined ? { 'if-match': `"${o.match}"` } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      }
      const refuse = async (r, status, code) => {
        const x = await r.json()
        assert.deepEqual([r.status, x.code], [status, code], JSON.stringify(x))
      }
      const category = await lookup('category'),
        make = await lookup('make'),
        model = await lookup('model', make),
        otherMake = await lookup('make'),
        deadMake = await lookup('make', null, false)
      for (const kind of ['workflow', 'intake', 'qc']) {
        const id = randomUUID()
        L.templates.push(id)
        await q.query(
          `insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,1,'{}','published')`,
          [id, kind, 't' + id.slice(0, 8)],
        )
      }
      L.lookups.unshift(L.lookups.pop()) // keep the category first for service rows
      await q.query(
        `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','draft')`,
        [policy, 'f' + tag],
      )
      const svc = await service('emergency'),
        svcEither = await service('either'),
        svcScheduled = await service('scheduled'),
        svcOff = await service('emergency', false)
      const triage = (o = {}) => ({
        starts: 'no',
        smoke: 'no',
        leak: 'unknown',
        hot: 'na',
        fuel_smell: 'no',
        road_hazard: 'no',
        preference: 'onsite',
        ...o,
      })
      const plateOf = () => 'T-' + randomBytes(3).toString('hex').toUpperCase()
      const body = (o = {}) => ({
        phone: phone(),
        name: 'Guest One',
        vehicle: { make, model, model_year: 2019, plate: plateOf() },
        issue: 'Car will not start on the ring road',
        lat: 30.0444196,
        lon: 31.2357116,
        service_ids: [svc],
        triage: triage(),
        ...o,
      })
      const row = async (id) => (await q.query('select * from request where id=$1', [id])).rows[0]
      const make1 = async (b, o) => {
        const r = await call('', b, o)
        assert.equal(r.status, 200, JSON.stringify(await r.clone().json()))
        const x = await r.json()
        L.requests.push(x.id)
        return x
      }

      // Validation.
      assert.equal((await call('', body(), { nokey: true })).status, 400)
      for (const b of [
        undefined,
        null,
        {},
        { ...body(), extra: 1 },
        { ...body(), address: undefined, lat: undefined, lon: undefined },
        { ...body(), lon: undefined },
        { ...body(), lat: 91 },
        { ...body(), phone: '0100' },
        { ...body(), name: ' ' },
        { ...body(), service_ids: [] },
        { ...body(), service_ids: [svc, svc] },
        { ...body(), service_ids: ['x'] },
        { ...body(), triage: triage({ starts: 'maybe' }) },
        { ...body(), triage: { starts: 'yes' } },
        { ...body(), vehicle: { make, model, plate: 'A1' } },
        { ...body(), issue: '' },
      ])
        assert.equal((await call('', b)).status, 400, JSON.stringify(b))
      // Services and vehicle values must be real.
      for (const ids of [[randomUUID()], [svcScheduled], [svcOff], [svc, svcScheduled]])
        await refuse(await call('', body({ service_ids: ids })), 422, 'INVALID_SERVICES')
      const wrong = [
        { make: otherMake, model },
        { make: deadMake, model },
        { make, model: randomUUID() },
      ]
      for (const v of wrong)
        await refuse(
          await call('', body({ vehicle: { ...v, model_year: 2019, plate: plateOf() } })),
          422,
          'INVALID_REFERENCE',
        )
      assert.equal(sent.length, 0)
      assert.equal(
        (await q.query('select count(*)::int n from request where id=any($1)', [L.requests])).rows[0].n,
        0,
      )

      // A guest request.
      const p1 = phone(),
        b1 = body({
          phone: p1,
          address: 'Ring Road, km 12',
          service_ids: [svc, svcEither],
          triage: triage({ smoke: 'yes', preference: 'tow', notes: 'smells hot' }),
        })
      const key = randomUUID()
      const out = await make1(b1, { key })
      assert.deepEqual(Object.keys(out).sort(), ['challenge_id', 'id', 'ref', 'version'])
      assert.equal(out.version, 1)
      assert.match(out.ref, /^EM-[0-9A-F]{12}$/)
      let r = await row(out.id)
      assert.deepEqual(
        [
          r.owner,
          r.guest_phone,
          r.contact_name,
          r.verification,
          r.verified_at,
          r.channel,
          r.priority,
          r.hazard,
          r.method,
          r.state,
          r.address,
        ],
        [
          null,
          p1,
          'Guest One',
          'pending',
          null,
          'app',
          'emergency',
          true,
          'tow',
          'submitted',
          'Ring Road, km 12',
        ],
      )
      assert.equal(Number(r.lat), 30.04442)
      assert.equal(
        (await q.query('select count(*)::int n from request_item where request=$1', [out.id])).rows[0].n,
        2,
      )
      const tr = (await q.query('select * from triage where request=$1', [out.id])).rows[0]
      assert.deepEqual(
        [tr.smoke, tr.preference, tr.notes, tr.verification],
        ['yes', 'tow', 'smells hot', 'required'],
      )
      const veh = (await q.query('select * from vehicle where id=$1', [r.vehicle])).rows[0]
      assert.equal(veh.normalized_plate, b1.vehicle.plate.replace(/-/g, '').toUpperCase())
      assert.equal(
        (await q.query('select count(*)::int n from ownership where vehicle=$1', [veh.id])).rows[0].n,
        0,
      )
      const ch = (await q.query('select * from challenge where id=$1', [out.challenge_id])).rows[0]
      assert.deepEqual([ch.purpose, ch.target, ch.phone, ch.consumed_at], ['contact', out.id, p1, null])
      assert.equal(sent.length, 1)
      assert.equal(sent[0].to, p1)
      assert.equal(
        (await q.query('select count(*)::int n from principal where phone=$1', [p1])).rows[0].n,
        0,
        'no account is made',
      )
      const au = (
        await q.query(
          `select after_data from audit_event where action='emergency_create' AND target=$1`,
          [out.id],
        )
      ).rows
      assert.equal(au.length, 1)
      assert.ok(!JSON.stringify(au).includes(p1) && !JSON.stringify(au).includes('Ring Road'))
      // Replays return the same answer and send nothing new.
      assert.deepEqual(await (await call('', b1, { key })).json(), out)
      await refuse(await call('', { ...b1, name: 'Else' }, { key }), 409, 'IDEMPOTENCY_CONFLICT')
      assert.equal(sent.length, 1)
      // A hazard-free request needs no callback yet, and a known plate reuses its vehicle.
      const calm = await make1(
        body({
          vehicle: {
            make,
            model,
            model_year: 2019,
            plate: b1.vehicle.plate.toLowerCase().replace('-', ' '),
          },
        }),
      )
      assert.equal((await row(calm.id)).vehicle, r.vehicle)
      assert.equal((await row(calm.id)).hazard, false)
      assert.equal(
        (await q.query('select verification from triage where request=$1', [calm.id])).rows[0]
          .verification,
        'unassessed',
      )
      // A failed send leaves nothing behind and keeps the key.
      failSend = true
      const fk = randomUUID(),
        fb = body()
      await refuse(await call('', fb, { key: fk }), 503, 'DELIVERY_UNAVAILABLE')
      assert.equal(
        (await q.query('select count(*)::int n from request where guest_phone=$1', [fb.phone])).rows[0]
          .n,
        0,
      )
      assert.equal(
        (
          await q.query('select count(*)::int n from vehicle where normalized_plate=$1', [
            fb.vehicle.plate.replace('-', ''),
          ])
        ).rows[0].n,
        0,
      )
      failSend = false
      const again = await make1(fb, { key: fk })
      assert.ok(again.id)
      // Only a few unverified requests may be open for one number.
      const busy = phone()
      for (let n = 0; n < 3; n++) await make1(body({ phone: busy }))
      await refuse(await call('', body({ phone: busy })), 429, 'TOO_MANY_OPEN_REQUESTS')

      // Proving the phone.
      const code1 = sent.find((s) => s.to === p1).code
      const contact = (id, ch, code, o) => call(`/${id}/contact`, { challenge_id: ch, code }, o)
      assert.equal((await contact(out.id, out.challenge_id, '1', { nokey: true })).status, 400)
      assert.equal(
        (await call('/nope/contact', { challenge_id: out.challenge_id, code: '1' })).status,
        400,
      )
      await refuse(
        await contact(out.id, out.challenge_id, code1 === '000000' ? '000001' : '000000'),
        401,
        'INVALID_CODE',
      )
      assert.equal(
        (await q.query('select attempts from challenge where id=$1', [out.challenge_id])).rows[0]
          .attempts,
        1,
      )
      assert.equal((await row(out.id)).verified_at, null)
      await refuse(await contact(calm.id, out.challenge_id, code1), 401, 'INVALID_CODE')
      await refuse(await contact(out.id, randomUUID(), code1), 401, 'INVALID_CODE')
      const ck = randomUUID()
      const ok = await contact(out.id, out.challenge_id, code1, { key: ck })
      assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()))
      const cap = await ok.json()
      assert.deepEqual(Object.keys(cap).sort(), ['capability', 'expires_at'])
      assert.ok(new Date(cap.expires_at) > new Date())
      r = await row(out.id)
      assert.deepEqual([r.verification, r.version], ['otp', 2])
      assert.ok(r.verified_at)
      assert.equal(
        (await q.query('select count(*)::int n from principal where phone=$1', [p1])).rows[0].n,
        0,
      )
      await refuse(await contact(out.id, out.challenge_id, code1), 401, 'INVALID_CODE')
      await refuse(await contact(out.id, out.challenge_id, code1, { key: ck }), 401, 'INVALID_CODE')
      // Five wrong tries lock a code, even for the right one.
      const lock = await make1(body())
      const lockCode = sent.at(-1).code
      for (let n = 0; n < 5; n++)
        await contact(lock.id, lock.challenge_id, lockCode === '123456' ? '123450' : '123456')
      await refuse(await contact(lock.id, lock.challenge_id, lockCode), 401, 'INVALID_CODE')

      // Resending: only to the stored number, and unknown requests look the same.
      const p2 = phone(),
        rs = await make1(body({ phone: p2 }))
      const before = sent.length
      const rk = randomUUID()
      const rr = await call(`/${rs.id}/resend`, { phone: p2 }, { key: rk })
      assert.equal(rr.status, 200)
      const rsOut = await rr.json()
      assert.deepEqual(Object.keys(rsOut).sort(), ['challenge_id', 'expires_at'])
      assert.equal(sent.length, before + 1)
      assert.deepEqual(await (await call(`/${rs.id}/resend`, { phone: p2 }, { key: rk })).json(), rsOut)
      assert.equal(sent.length, before + 1)
      const oldOne = (await q.query('select expires_at from challenge where id=$1', [rs.challenge_id]))
        .rows[0].expires_at
      assert.ok(new Date(oldOne) <= new Date(), 'the earlier code is dead')
      const fake = await call(`/${randomUUID()}/resend`, { phone: p2 })
      const wrongPhone = await call(`/${rs.id}/resend`, { phone: phone() })
      for (const x of [fake, wrongPhone]) {
        assert.equal(x.status, 200)
        assert.deepEqual(Object.keys(await x.json()).sort(), ['challenge_id', 'expires_at'])
      }
      assert.equal(sent.length, before + 1, 'nothing is sent for an unknown request or the wrong number')
      assert.equal((await call(`/${rs.id}/resend`, { phone: 'x' })).status, 400)
      await refuse(await contact(rs.id, rs.challenge_id, sent[before - 1].code), 401, 'INVALID_CODE')
      const second = await contact(rs.id, rsOut.challenge_id, sent[before].code)
      assert.equal(second.status, 200, 'the new code works')

      // Evidence needs this request's capability, a fresh version, and clean files uploaded for it.
      const asset = async (state, attachTo, owner = null) => {
        const id = randomUUID()
        L.assets.push(id)
        await q.query(
          `insert into asset(id,object_key,media_type,bytes,checksum,state) values($1,$2,'image/jpeg',10,'c',$3)`,
          [id, 'k/' + id, state],
        )
        if (attachTo)
          await q.query(
            `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'request',$3,'intake','operations')`,
            [randomUUID(), id, attachTo],
          )
        return id
      }
      const good = await asset('clean', out.id),
        pending = await asset('pending', out.id),
        stray = await asset('clean', null),
        foreign = await asset('clean', calm.id)
      const ev = (id, assets, o = {}) =>
        call(`/${id}/evidence`, { assets }, { match: 2, cap: cap.capability, ...o })
      assert.equal((await ev(out.id, [good], { cap: undefined })).status, 401)
      assert.equal((await ev(out.id, [good], { cap: 'garbage' })).status, 401)
      assert.equal((await ev(out.id, [good], { cap: cap.capability.slice(0, -2) + 'xx' })).status, 401)
      const other = new SignedCapabilities().issue(calm.id)
      assert.equal((await ev(out.id, [good], { cap: other.capability })).status, 401, 'another request')
      const old = new SignedCapabilities(() => Date.now() - 3 * 3600_000).issue(out.id)
      assert.equal((await ev(out.id, [good], { cap: old.capability })).status, 401, 'expired')
      assert.equal((await ev(out.id, [good], { match: undefined })).status, 400)
      assert.equal((await ev(out.id, [])).status, 400)
      assert.equal((await ev(out.id, [good, good])).status, 400)
      assert.equal((await ev('nope', [good])).status, 400)
      await refuse(await ev(out.id, [good], { match: 9 }), 412, 'STALE_VERSION')
      for (const a of [pending, stray, foreign, randomUUID()])
        await refuse(await ev(out.id, [good, a]), 422, 'INVALID_ASSET')
      const vis = async (a) =>
        (await q.query('select visibility from attachment where asset=$1', [a])).rows[0].visibility
      assert.equal(await vis(good), 'operations')
      const ek = randomUUID()
      const done = await ev(out.id, [good], { key: ek })
      assert.equal(done.status, 200, JSON.stringify(await done.clone().json()))
      const rec = await done.json()
      assert.deepEqual(
        [rec.id, rec.version, rec.state, rec.related],
        [out.id, 3, 'evidence_attached', [good]],
      )
      assert.equal(await vis(good), 'related')
      assert.equal((await row(out.id)).version, 3)
      assert.deepEqual(await (await ev(out.id, [good], { key: ek })).json(), rec)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const reqs = (
        await q
          .query(
            `select id from request where contact_name='Guest One' AND created_at>now()-interval '1 hour'`,
          )
          .catch(() => ({ rows: [] }))
      ).rows.map((r) => r.id)
      const all = [...new Set([...L.requests, ...reqs])]
      const veh = (
        await q.query('select vehicle from request where id=any($1)', [all]).catch(() => ({ rows: [] }))
      ).rows.map((r) => r.vehicle)
      await run('delete from audit_event where target=any($1)', [all])
      await run('delete from attachment where asset=any($1)', [L.assets])
      await run('delete from asset where id=any($1)', [L.assets])
      await run('delete from challenge where target=any($1)', [all])
      await run('delete from triage where request=any($1)', [all])
      await run('delete from request_item where request=any($1)', [all])
      await run('delete from request where id=any($1)', [all])
      await run('delete from vehicle where id=any($1)', [veh])
      await run('delete from service where id=any($1)', [L.services])
      await run('delete from template where id=any($1)', [L.templates])
      await run('delete from policy where id=$1', [policy])
      await run('delete from lookup where id=any($1)', [[...L.lookups].reverse()])
      await run('delete from dedup where key=any($1)', [keys])
      await q.end().catch(() => {})
    }
  },
)
