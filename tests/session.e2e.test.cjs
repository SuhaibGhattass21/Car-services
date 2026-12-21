require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { DataSource } = require('typeorm')
const { Client } = require('pg')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')
const {
  SessionRepository,
} = require('../dist/modules/identity/infrastructure/persistence/session.repository')
const {
  sessionMiddleware,
} = require('../dist/modules/identity/presentation/middleware/session.middleware')

test(
  'session middleware resolves live sessions only and guards cookie writes',
  { timeout: 30000 },
  async () => {
    const q = new Client(dbConfig('migrator')),
      db = new DataSource({ type: 'postgres', ...dbConfig('app'), username: 'auto_app' })
    const dept = randomUUID(),
      made = []
    const mk = async ({
      kind = 'staff',
      state = 'active',
      staffActive = true,
      end = null,
      revoked = false,
      expires = "now() + interval '1 hour'",
    } = {}) => {
      const p = randomUUID(),
        token = randomBytes(32).toString('base64url')
      made.push(p)
      await q.query(`insert into principal(id,kind,login,state) values($1,$2,$3,$4)`, [
        p,
        kind,
        'sm-' + p,
        state,
      ])
      if (kind !== 'customer')
        await q.query(
          `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,end_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',$5,$6)`,
          [randomUUID(), p, 'S' + p, dept, end, staffActive],
        )
      await q.query(
        `insert into session_record(id,actor,device,token_hash,expires_at,revoked_at) values($1,$2,'t',$3,${expires},${revoked ? 'now()' : 'null'})`,
        [randomUUID(), p, tokenHash(token)],
      )
      return { p, token }
    }
    const run = async (headers, method = 'GET') => {
      const req = { method, headers },
        out = { status: undefined, body: undefined, nexted: false }
      const res = {
        status(c) {
          out.status = c
          return res
        },
        setHeader() {},
        json(b) {
          out.body = b
        },
      }
      await mw(req, res, () => {
        out.nexted = true
      })
      return { ...out, actor: req.actor }
    }
    let mw
    try {
      await q.connect()
      await db.initialize()
      mw = sessionMiddleware(new SessionRepository(db), ['https://admin.example'])
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'d','D',true)`,
        [dept, 's' + dept.slice(0, 8)],
      )
      const live = await mk(),
        customer = await mk({ kind: 'customer' })

      assert.equal((await run({})).actor, undefined)
      assert.equal((await run({})).nexted, true)
      const b = await run({ authorization: 'Bearer ' + live.token }, 'POST')
      assert.equal(b.actor.principal, live.p)
      assert.equal(b.actor.via, 'bearer')
      assert.equal(b.actor.kind, 'staff')
      assert.equal((await run({ authorization: 'Bearer ' + customer.token })).actor.kind, 'customer')
      assert.equal((await run({ authorization: 'Bearer nope' })).actor, undefined)

      const cookie = (extra = '') => `session=${live.token}; csrf_token=abc${extra}`
      assert.equal((await run({ cookie: cookie() })).actor.via, 'cookie')
      const post = (h) => run({ cookie: cookie(), ...h }, 'POST')
      let r = await post({})
      assert.equal(r.status, 403)
      assert.equal(r.body.code, 'ORIGIN_NOT_ALLOWED')
      assert.equal(r.nexted, false)
      assert.equal((await post({ origin: 'https://evil.example', 'x-csrf-token': 'abc' })).status, 403)
      r = await post({ origin: 'https://admin.example' })
      assert.equal(r.body.code, 'CSRF_REJECTED')
      assert.equal((await post({ origin: 'https://admin.example', 'x-csrf-token': 'abd' })).status, 403)
      r = await post({ origin: 'https://admin.example', 'x-csrf-token': 'abc' })
      assert(r.nexted && r.actor.principal === live.p)
      assert.equal(
        (
          await run(
            { cookie: `session=${live.token}`, origin: 'https://admin.example', 'x-csrf-token': 'x' },
            'DELETE',
          )
        ).status,
        403,
      )

      for (const [name, opts] of Object.entries({
        revoked: { revoked: true },
        expired: { expires: "now() - interval '1 second'" },
        suspended: { state: 'suspended' },
        disabledStaff: { staffActive: false },
        endedEmployment: { end: '2020-06-01' },
      })) {
        const s = await mk(opts)
        assert.equal((await run({ authorization: 'Bearer ' + s.token })).actor, undefined, name)
      }
      // Revocation and disablement apply on the very next call.
      assert((await run({ authorization: 'Bearer ' + live.token })).actor)
      await q.query('update staff set active=false where actor=$1', [live.p])
      assert.equal((await run({ authorization: 'Bearer ' + live.token })).actor, undefined)
      await q.query('update staff set active=true where actor=$1', [live.p])
      await q.query('update session_record set revoked_at=now() where actor=$1', [live.p])
      assert.equal((await run({ authorization: 'Bearer ' + live.token })).actor, undefined)
    } finally {
      for (const p of made) {
        await q.query('delete from session_record where actor=$1', [p]).catch(() => {})
        await q.query('delete from staff where actor=$1', [p]).catch(() => {})
        await q.query('delete from principal where id=$1', [p]).catch(() => {})
      }
      await q.query('delete from department where id=$1', [dept]).catch(() => {})
      if (db.isInitialized) await db.destroy()
      await q.end().catch(() => {})
    }
  },
)
