require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes, createHash } = require('node:crypto')
const { inflateRawSync } = require('node:zlib')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { Connections } = require('../dist/platform/connections')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')
const {
  AuthorizerRepository,
} = require('../dist/modules/identity/infrastructure/persistence/authorizer.repository')
const {
  ExportWorkerService,
} = require('../dist/modules/evidence/application/services/export-worker.service')
const {
  ExportJobRepository,
} = require('../dist/modules/evidence/infrastructure/persistence/export-job.repository')
const {
  ExportSourceRepository,
} = require('../dist/modules/evidence/infrastructure/persistence/export-source.repository')
const {
  BuiltInReportFile,
} = require('../dist/modules/evidence/infrastructure/adapters/report-file.adapter')
const {
  UnavailableStorage,
} = require('../dist/modules/evidence/infrastructure/adapters/unavailable-storage.adapter')

/** The sheet of a spreadsheet, read the way a program opens it: through the zip's central directory. */
function sheetOf(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const count = buf.readUInt16LE(end + 10)
  let at = buf.readUInt32LE(end + 16)
  for (let i = 0; i < count; i++) {
    const csize = buf.readUInt32LE(at + 20),
      nlen = buf.readUInt16LE(at + 28),
      xlen = buf.readUInt16LE(at + 30),
      clen = buf.readUInt16LE(at + 32),
      local = buf.readUInt32LE(at + 42)
    const name = buf.subarray(at + 46, at + 46 + nlen).toString('utf8')
    if (name === 'xl/worksheets/sheet1.xml') {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
      return inflateRawSync(buf.subarray(start, start + csize)).toString('utf8')
    }
    at += 46 + nlen + xlen + clen
  }
  throw Error('no sheet')
}

test(
  'export worker: build, publish and guard the files of queued exports',
  { timeout: 240000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'ew' + randomBytes(4).toString('hex'),
      dept = randomUUID(),
      made = [],
      roles = [],
      keys = [],
      jobs = [],
      requests = [],
      vehicles = [],
      lookups = []
    const conns = new Connections()
    let app
    const account = async (kind, grants = []) => {
      const p = randomUUID(),
        token = randomBytes(32).toString('base64url'),
        id = randomUUID()
      made.push(p)
      await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
        p,
        kind,
        'st-' + p.slice(0, 8),
        null,
      ])
      await q.query(
        `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
        [id, p, 'E' + p.slice(0, 8), dept],
      )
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
      await q.query(
        `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
        [randomUUID(), p, tokenHash(token)],
      )
      return { p, token, id, role: r }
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
      await conns.open()
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [dept, tag],
      )
      const grants = (scope) =>
        ['post_exports', 'get_exports_id_status', 'get_invoices', 'get_files_id_access'].map((o) => [
          o,
          scope,
        ])
      const fin = await account('staff', grants('organization')),
        other = await account('staff', grants('organization')),
        lim = await account('staff', grants('assigned'))
      // A fake storage the test controls: nothing real is contacted.
      const stored = new Map()
      const storage = {
        put: async (i) => void stored.set(i.key, { body: i.body, media_type: i.media_type }),
        accessGrant: async (i) => 'https://storage.invalid/get/' + i.key,
        uploadGrant: async () => Promise.reject(new Error('unused')),
        inspect: async () => null,
      }
      app = await createApp({ storage })
      await app.listen(0, '127.0.0.1')
      const root = (await app.getUrl()) + '/api/v1'
      const staffIds = [fin.id, other.id, lim.id]
      const worker = (st = storage) =>
        new ExportWorkerService(
          new ExportJobRepository(conns.db, staffIds),
          new ExportSourceRepository(conns.db),
          new BuiltInReportFile(),
          st,
          new AuthorizerRepository(conns.db),
        )
      const make = await lookup('make'),
        model = await lookup('model', make)
      const vehicle = randomUUID()
      vehicles.push(vehicle)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
        [vehicle, make, model, tag],
      )
      const job = async (coordinator) => {
        const req = randomUUID(),
          id = randomUUID()
        requests.push(req)
        jobs.push(id)
        await q.query(
          `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed')`,
          [req, 'R' + req.slice(0, 12), vehicle],
        )
        await q.query(
          `insert into job(id,ref,request,vehicle,coordinator,state) values($1,$2,$3,$4,$5,'active')`,
          [id, 'J' + id.slice(0, 12), req, vehicle, coordinator],
        )
        return id
      }
      const J1 = await job(fin.id),
        J2 = await job(lim.id),
        J3 = await job(fin.id)
      const invoice = async (j, state, total, daysAgo, label) => {
        const ref = 'X' + label + tag
        await q.query(
          `insert into invoice(id,ref,revision,job,currency,discount,taxes,total,state,created_at,updated_at)
 values($1,$2,1,$3,'EGP',0,0,$4,$5,now()-($6::int*interval '1 day'),now()-($6::int*interval '1 day'))`,
          [randomUUID(), ref, j, total, state, daysAgo],
        )
        return ref
      }
      const I1 = await invoice(J1, 'issued', 1000, 5, 'one'),
        I2 = await invoice(J1, 'draft', 200, 0, 'two'),
        I3 = await invoice(J2, 'issued', 500, 3, 'three'),
        I4 = await invoice(J3, 'issued', 700, 60, 'four')

      const ask = async (body, u = fin) => {
        const key = randomUUID()
        keys.push(key)
        const r = await fetch(root + '/exports', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer ' + u.token,
            'idempotency-key': key,
          },
          body: JSON.stringify(body),
        })
        assert.equal(r.status, 201, 'ask')
        return (await r.json()).id
      }
      const status = async (id, u = fin) =>
        (
          await fetch(`${root}/exports/${id}/status`, {
            headers: { authorization: 'Bearer ' + u.token },
          })
        ).json()
      const download = (asset, u = fin) =>
        fetch(`${root}/files/${asset}/access`, { headers: { authorization: 'Bearer ' + u.token } })
      const row = async (id) => (await q.query('select * from export_job where id=$1', [id])).rows[0]
      const audit = async (id, action) =>
        (await q.query(`select after_data from audit_event where target=$1 and action=$2`, [id, action]))
          .rows
      const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)

      // A spreadsheet: only what the requester can read, within the state asked for
      const e1 = await ask({ report: 'invoices', format: 'xlsx', filters: { status: 'issued' } })
      assert.deepEqual(await worker().runOnce(), { done: 1, failed: 0, requeued: 0, expired: 0 })
      const s1 = await status(e1)
      assert.equal(s1.state, 'ready')
      assert.ok(s1.asset && s1.expires)
      const a1 = (await q.query('select * from asset where id=$1', [s1.asset])).rows[0]
      const file1 = stored.get(a1.object_key)
      assert.equal(a1.object_key, `exports/${e1}.xlsx`)
      assert.deepEqual([a1.owner, a1.state, a1.media_type], [fin.p, 'clean', file1.media_type])
      assert.match(a1.media_type, /spreadsheetml\.sheet$/)
      assert.equal(Number(a1.bytes), file1.body.length)
      assert.equal(a1.checksum, createHash('sha256').update(file1.body).digest('hex'))
      const sheet1 = sheetOf(file1.body)
      for (const ref of [I1, I3, I4]) assert.ok(sheet1.includes(ref), ref)
      assert.ok(!sheet1.includes(I2), 'a draft is outside the state asked for')
      assert.ok(!/proof|evidence/i.test(sheet1))
      const ttl = Date.parse(s1.expires) - Date.now()
      assert.ok(ttl > 23 * 3600000 && ttl <= 24 * 3600000 + 60000)
      assert.equal((await audit(e1, 'export_ready')).length, 1)

      // A period in whole days, and a PDF of the same data
      const e2 = await ask({
        report: 'invoices',
        format: 'pdf',
        filters: { starts: day(10), ends: day(0) },
      })
      await worker().runOnce()
      const file2 = stored.get(`exports/${e2}.pdf`)
      assert.ok(file2.body.subarray(0, 8).toString() === '%PDF-1.4')
      const pdf = file2.body.toString('latin1')
      for (const ref of [I1, I2, I3]) assert.ok(pdf.includes(`(${ref}) Tj`), ref)
      assert.ok(!pdf.includes(I4), 'sixty days ago is outside the period')
      assert.equal(file2.media_type, 'application/pdf')

      // An assigned scope exports only its own jobs, exactly as the invoice list shows them
      const e3 = await ask({ report: 'invoices', format: 'xlsx' }, lim)
      await worker().runOnce()
      const sheet3 = sheetOf(stored.get(`exports/${e3}.xlsx`).body)
      assert.ok(sheet3.includes(I3))
      for (const ref of [I1, I2, I4]) assert.ok(!sheet3.includes(ref), ref)

      // Download: only the requester, and only while their rights hold
      assert.equal((await download(s1.asset)).status, 200)
      assert.equal(
        (await (await download(s1.asset)).json()).url,
        'https://storage.invalid/get/' + a1.object_key,
      )
      assert.equal((await download(s1.asset, other)).status, 404) // wide reach is not enough
      assert.equal((await download(s1.asset, lim)).status, 404)
      const grant = `update grant_rule set active=$2 where role=$1 and operation=$3`
      await q.query(grant, [fin.role, false, 'post_exports'])
      assert.equal((await download(s1.asset)).status, 403) // refused after revocation
      await q.query(grant, [fin.role, true, 'post_exports'])
      await q.query(grant, [fin.role, false, 'get_invoices'])
      assert.equal((await download(s1.asset)).status, 403)
      await q.query(grant, [fin.role, true, 'get_invoices'])
      assert.equal((await download(s1.asset)).status, 200)

      // Rights revoked before the work starts: no file, no data, a recorded reason
      const e4 = await ask({ report: 'invoices', format: 'xlsx' })
      const before = stored.size
      await q.query(grant, [fin.role, false, 'get_invoices'])
      assert.deepEqual(await worker().runOnce(), { done: 0, failed: 1, requeued: 0, expired: 0 })
      await q.query(grant, [fin.role, true, 'get_invoices'])
      assert.equal((await row(e4)).state, 'failed')
      assert.equal((await row(e4)).asset, null)
      assert.equal(stored.size, before)
      assert.deepEqual(
        (await audit(e4, 'export_failed')).map((x) => x.after_data),
        [{ reason: 'permission_revoked' }],
      )
      assert.equal((await status(e4)).state, 'failed')

      // A requester who is no longer active staff
      const e5 = await ask({ report: 'invoices', format: 'xlsx' }, lim)
      await q.query('update staff set active=false where id=$1', [lim.id])
      await worker().runOnce()
      await q.query('update staff set active=true where id=$1', [lim.id])
      assert.deepEqual(
        (await audit(e5, 'export_failed')).map((x) => x.after_data),
        [{ reason: 'requester_inactive' }],
      )

      // No storage provider activated: a clear failure, nothing half-made
      const e6 = await ask({ report: 'invoices', format: 'xlsx' })
      assert.equal((await worker(new UnavailableStorage()).runOnce()).failed, 1)
      assert.equal((await row(e6)).state, 'failed')
      assert.equal((await row(e6)).asset, null)
      assert.deepEqual(
        (await audit(e6, 'export_failed')).map((x) => x.after_data),
        [{ reason: 'storage_unavailable' }],
      )

      // A crashed worker's export goes back to the queue; one still moving is left alone
      const e7 = await ask({ report: 'invoices', format: 'xlsx' })
      const e8 = await ask({ report: 'invoices', format: 'xlsx' })
      await q.query(
        `update export_job set state='running',updated_at=now()-interval '30 minutes' where id=$1`,
        [e7],
      )
      await q.query(`update export_job set state='running',updated_at=now() where id=$1`, [e8])
      const rec = await worker().runOnce()
      assert.deepEqual([rec.requeued, rec.done], [1, 1])
      assert.equal((await row(e7)).state, 'ready')
      assert.equal((await row(e8)).state, 'running')
      await q.query(`update export_job set state='failed' where id=$1`, [e8])

      // Two workers at once: every export is made exactly once
      const many = []
      for (let i = 0; i < 6; i++) many.push(await ask({ report: 'invoices', format: 'xlsx' }))
      const [r1, r2] = await Promise.all([worker().runOnce(), worker().runOnce()])
      assert.equal(r1.done + r2.done, 6)
      assert.equal(r1.failed + r2.failed, 0)
      for (const id of many) {
        assert.equal((await row(id)).state, 'ready')
        assert.equal(
          (
            await q.query('select count(*)::int n from asset where object_key=$1', [
              `exports/${id}.xlsx`,
            ])
          ).rows[0].n,
          1,
        )
      }

      // A worker that lost its export (taken over after a stall) cannot publish it
      const e9 = await ask({ report: 'invoices', format: 'xlsx' })
      const jobs9 = new ExportJobRepository(conns.db, staffIds)
      const claim = await jobs9.claimNext()
      assert.equal(claim.id, e9)
      await q.query(`update export_job set version=version+1 where id=$1`, [e9])
      assert.equal(
        await jobs9.finish(
          claim,
          { key: 'exports/x', media_type: 'x', bytes: 1, checksum: '0'.repeat(64) },
          24,
        ),
        false,
      )
      assert.equal(
        (await q.query(`select count(*)::int n from asset where object_key='exports/x'`)).rows[0].n,
        0,
      )
      await q.query(`update export_job set state='failed' where id=$1`, [e9])

      // The window closes: the export expires, its file is archived and cannot be downloaded
      await q.query(`update export_job set expires=now()-interval '1 minute' where id=$1`, [e1])
      assert.equal((await worker().runOnce()).expired, 1)
      assert.equal((await row(e1)).state, 'expired')
      assert.equal(
        (await q.query('select state from asset where id=$1', [s1.asset])).rows[0].state,
        'archived',
      )
      assert.notEqual((await download(s1.asset)).status, 200)
      assert.equal((await status(e1)).state, 'expired')
    } finally {
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      const mine = `(select id from export_job where staff in (select id from staff where actor=any($1)))`
      await run(`delete from audit_event where target in ${mine}`, [made])
      await run('delete from audit_event where actor=any($1)', [made])
      const assets = (
        await q
          .query(
            `select asset from export_job where asset is not null and staff in (select id from staff where actor=any($1))`,
            [made],
          )
          .catch(() => ({ rows: [] }))
      ).rows.map((r) => r.asset)
      await run(`delete from export_job where id in ${mine}`, [made])
      await run('delete from audit_event where target=any($1)', [assets])
      await run('delete from asset where id=any($1)', [assets])
      await run('delete from invoice where job=any($1)', [jobs])
      await run('delete from dedup where key=any($1)', [keys])
      if (app) await app.close().catch(() => {})
      await conns.close().catch(() => {})
      await run('delete from job where id=any($1)', [jobs])
      await run('delete from request where id=any($1)', [requests])
      await run('delete from vehicle where id=any($1)', [vehicles])
      await run('delete from lookup where id=any($1)', [[...lookups].reverse()])
      await run('delete from staff_role where role=any($1)', [roles])
      await run('delete from grant_rule where role=any($1)', [roles])
      await run('delete from session_record where actor=any($1)', [made])
      await run('delete from staff where actor=any($1)', [made])
      await run('delete from principal where id=any($1)', [made])
      await run('delete from role where id=any($1)', [roles])
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
    }
  },
)
