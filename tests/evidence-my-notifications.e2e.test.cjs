require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'my notifications: a customer reads only their delivered messages',
  { timeout: 120000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'mn' + randomBytes(4).toString('hex'),
      dept = randomUUID(),
      made = [],
      lookups = []
    let app, vehicle, job, req, milestone
    const account = async (kind) => {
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
      else
        await q.query(
          `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,'t','employee','2020-01-01',true)`,
          [id, p, 'E' + p.slice(0, 8), dept],
        )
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
      await q.query(
        `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
        [dept, tag],
      )
      const a = await account('customer'),
        b = await account('customer'),
        staff = await account('staff')
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const root = (await app.getUrl()) + '/api/v1'
      const make = await lookup('make'),
        model = await lookup('model', make)
      vehicle = randomUUID()
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
        [vehicle, make, model, tag],
      )
      req = randomUUID()
      job = randomUUID()
      milestone = randomUUID()
      await q.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state,owner)
 values($1,$2,'+201000000003','G','otp',$3,'app','scheduled',false,'x','addr','pickup','confirmed',$4)`,
        [req, 'R' + req.slice(0, 12), vehicle, a.id],
      )
      await q.query(
        `insert into job(id,ref,request,vehicle,coordinator,state,owner) values($1,$2,$3,$4,$5,'active',$6)`,
        [job, 'J' + job.slice(0, 12), req, vehicle, staff.id, a.id],
      )
      await q.query(
        `insert into milestone(id,job,code,message_ar,message_en,publisher,published) values($1,$2,'dispatched','ar','en',$3,now())`,
        [milestone, job, staff.id],
      )
      const ids = {}
      const note = async (name, customer, channel, state, minutesAgo, withMilestone = false) => {
        const id = randomUUID()
        ids[name] = id
        await q.query(
          `insert into notification(id,customer,request,milestone,channel,dedupe,template_code,state,sent,read_at,created_at,updated_at)
 values($1,$2,$3,$4,$5,$6,'milestone_dispatched',$7,
 case when $7 in ('sent','read') then now()-($8::int*interval '1 minute') end,
 case when $7='read' then now()-($8::int*interval '1 minute') end,
 now()-($8::int*interval '1 minute'),now()-($8::int*interval '1 minute'))`,
          [
            id,
            customer,
            req,
            withMilestone ? milestone : null,
            channel,
            'n:' + tag + ':' + name,
            state,
            minutesAgo,
          ],
        )
      }
      await note('sent', a.id, 'in_app', 'sent', 30, true)
      await note('read', a.id, 'in_app', 'read', 20)
      await note('push', a.id, 'push', 'sent', 25, true)
      await note('pending', a.id, 'in_app', 'pending', 15)
      await note('failed', a.id, 'in_app', 'failed', 10)
      await note('theirs', b.id, 'in_app', 'sent', 5)
      const get = (u, qs = '') =>
        fetch(`${root}/me/notifications${qs}`, {
          headers: u ? { authorization: 'Bearer ' + u.token } : {},
        })

      // Only delivered in-app messages of the caller, with no channel or internal detail
      const r = await get(a)
      assert.equal(r.status, 200)
      const body = await r.json()
      assert.deepEqual(
        body.items.map((x) => x.id),
        [ids.sent, ids.read],
      )
      assert.deepEqual(Object.keys(body.items[0]).sort(), [
        'id',
        'milestone',
        'sent',
        'state',
        'template_code',
      ])
      assert.equal(body.items[0].milestone, milestone)
      assert.equal(body.items[0].state, 'sent')
      assert.deepEqual(Object.keys(body.items[1]).sort(), [
        'id',
        'read_at',
        'sent',
        'state',
        'template_code',
      ])
      assert.equal(body.items[1].state, 'read')
      assert.ok(!JSON.stringify(body).includes('push'))
      assert.deepEqual(
        (await (await get(b)).json()).items.map((x) => x.id),
        [ids.theirs],
      )
      // Staff and anonymous callers are refused
      assert.equal((await get(staff)).status, 403)
      assert.equal((await get(null)).status, 401)
      // Paging and the update filter
      const p1 = await (await get(a, '?limit=1')).json()
      assert.deepEqual(
        p1.items.map((x) => x.id),
        [ids.sent],
      )
      assert.ok(p1.next_cursor)
      const p2 = await (await get(a, '?limit=1&cursor=' + encodeURIComponent(p1.next_cursor))).json()
      assert.deepEqual(
        p2.items.map((x) => x.id),
        [ids.read],
      )
      assert.equal(p2.next_cursor, undefined)
      assert.equal((await get(a, '?bogus=1')).status, 400)
      assert.equal((await get(a, '?limit=0')).status, 400)
      const since = await (
        await get(a, '?updated_after=' + new Date(Date.now() - 25 * 60000).toISOString())
      ).json()
      assert.deepEqual(
        since.items.map((x) => x.id),
        [ids.read],
      )
    } finally {
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run(`delete from notification where dedupe like $1`, ['n:' + tag + ':%'])
      await run('delete from milestone where id=$1', [milestone])
      if (app) await app.close().catch(() => {})
      await run('delete from job where id=$1', [job])
      await run('delete from request where id=$1', [req])
      await run('delete from vehicle where id=$1', [vehicle])
      await run('delete from lookup where id=any($1)', [[...lookups].reverse()])
      await run('delete from session_record where actor=any($1)', [made])
      await run('delete from customer where actor=any($1)', [made])
      await run('delete from staff where actor=any($1)', [made])
      await run('delete from principal where id=any($1)', [made])
      await run('delete from department where id=$1', [dept])
      await q.end().catch(() => {})
    }
  },
)
