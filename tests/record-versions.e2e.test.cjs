require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')
const { tokenHash } = require('../dist/modules/identity/domain/rules/credentials.rules')

test(
  'record versions: only where the caller could already read or change the record',
  { timeout: 120000 },
  async () => {
    const q = new Client(dbConfig('migrator'))
    const tag = 'rv' + randomBytes(4).toString('hex'),
      base = randomUUID(),
      other = randomUUID(),
      made = [],
      keys = [],
      roles = [],
      lookups = [],
      assets = [],
      L = {
        requests: [],
        vehicles: [],
        templates: [],
        policies: [],
        services: [],
        tasks: [],
        exceptions: [],
        attachments: [],
      }
    let app
    const role = async (name, grants) => {
      const id = randomUUID()
      roles.push(id)
      await q.query(`insert into role(id,code,label,active) values($1,$2,'x',true)`, [
        id,
        `${name}-${tag}`,
      ])
      for (const [op, scope] of grants)
        await q.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,true)`,
          [randomUUID(), id, op, scope],
        )
      return id
    }
    const account = async (name, o = {}) => {
      const { kind = 'staff', dept = base, r = null, manager = null } = o
      const p = randomUUID(),
        token = randomBytes(32).toString('base64url'),
        staff = randomUUID(),
        customer = randomUUID()
      made.push(p)
      await q.query(`insert into principal(id,kind,login,phone,state) values($1,$2,$3,$4,'active')`, [
        p,
        kind,
        kind === 'customer' ? null : `${name}-${tag}`,
        kind === 'customer' ? '+2010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') : null,
      ])
      if (kind === 'customer')
        await q.query(
          `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,'C','app',now())`,
          [customer, p],
        )
      else
        await q.query(
          `insert into staff(id,actor,employee_no,full_name,phone,department,manager,job_title,employment,start_date,active)
 values($1,$2,$3,'T','+201000000000',$4,$5,'t','employee','2020-01-01',true)`,
          [staff, p, 'E' + name + tag, dept, manager],
        )
      if (r)
        await q.query(
          `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 day')`,
          [randomUUID(), staff, r],
        )
      await q.query(
        `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,'d',$3,now()+interval '1 hour')`,
        [randomUUID(), p, tokenHash(token)],
      )
      return { p, token, staff, customer }
    }
    const lookup = async (family) => {
      const id = randomUUID()
      lookups.push(id)
      await q.query(
        `insert into lookup(id,family,code,label_en,label_ar,active) values($1,$2,$3,'x','x',true)`,
        [id, family, 'c' + id.slice(0, 8)],
      )
      return id
    }
    const GET_OPS = [
      'get_departments_id',
      'get_roles_id',
      'get_lookups_id',
      'get_services_id',
      'get_templates_id',
      'get_policies_id',
      'get_staff_id',
      'get_tasks_id',
      'get_exception_records_id',
      'get_attachments_id',
    ]
    try {
      await q.connect()
      for (const [id, c] of [
        [base, 'a'],
        [other, 'b'],
      ])
        await q.query(
          `insert into department(id,code,name_ar,name_en,active) values($1,$2,'b','B',true)`,
          [id, tag + c],
        )
      const rSa = await role(
        'sa',
        GET_OPS.map((o) => [o, 'organization']),
      )
      const rMgr = await role('mgr', [
        ['get_staff_id', 'department'],
        ['get_tasks_id', 'department'],
        ['get_exception_records_id', 'department'],
        ['get_departments_id', 'department'],
        ['get_attachments_id', 'department'],
      ])
      const rBoss = await role('boss', [
        ['get_staff_id', 'related'],
        ['get_tasks_id', 'related'],
      ])
      const rOwn = await role('own', [
        ['get_staff_id', 'own'],
        ['get_tasks_id', 'own'],
        ['get_attachments_id', 'own'],
      ])
      const rCmd = await role('cmd', [['patch_records_id_metadata', 'organization']])
      const sa = await account('sa', { r: rSa }),
        boss = await account('boss', { r: rBoss }),
        mgr = await account('mgr', { r: rMgr }),
        worker = await account('worker', { r: rOwn, manager: boss.staff }),
        away = await account('away', { dept: other, r: rOwn }),
        cmd = await account('cmd', { r: rCmd }),
        nobody = await account('nobody'),
        custA = await account('ca', { kind: 'customer' }),
        custB = await account('cb', { kind: 'customer' })
      const cat = await lookup('category'),
        make = await lookup('make'),
        model = await lookup('model'),
        vehicle = randomUUID()
      L.vehicles.push(vehicle)
      await q.query(
        `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,2020,'P','NP'||$4)`,
        [vehicle, make, model, tag],
      )
      const tpl = randomUUID(),
        pol = randomUUID(),
        svc = randomUUID(),
        reqId = randomUUID(),
        task = randomUUID(),
        exc = randomUUID(),
        attPublic = randomUUID(),
        attPrivate = randomUUID(),
        asset1 = randomUUID(),
        asset2 = randomUUID()
      L.templates.push(tpl)
      L.policies.push(pol)
      L.services.push(svc)
      L.requests.push(reqId)
      L.tasks.push(task)
      L.exceptions.push(exc)
      assets.push(asset1, asset2)
      await q.query(
        `insert into template(id,kind,code,revision,rules,state) values($1,'workflow',$2,1,'{}','published')`,
        [tpl, 't' + tpl.slice(0, 8)],
      )
      await q.query(
        `insert into policy(id,family,scope,revision,"values",state) values($1,$2,'s',1,'{}','approved')`,
        [pol, 'f' + pol.slice(0, 8)],
      )
      await q.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,workflow,intake,qc,pricing,active)
 values($1,$2,1,$3,'T','T','d','d','emergency','["roadside"]','review',$4,$4,$4,$5,true)`,
        [svc, 's' + svc.slice(0, 8), cat, tpl, pol],
      )
      await q.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,method,state)
 values($1,$2,$3,'+201000000003','G','otp',$4,'app','scheduled',false,'x','addr','undecided','fees')`,
        [reqId, 'R' + randomUUID().slice(0, 12), custA.customer, vehicle],
      )
      await q.query(
        `insert into task(id,department,role,request,kind,target_type,target,owner,claimed,state) values($1,$2,$3,$4,'k','t',$5,$6,now(),'claimed')`,
        [task, base, rSa, reqId, randomUUID(), worker.staff],
      )
      await q.query(
        `insert into exception_record(id,target_type,target,revision,action,requester,reason,state) values($1,'task',$2,1,'missing_pin',$3,'x','pending')`,
        [exc, task, worker.staff],
      )
      for (const a of [asset1, asset2])
        await q.query(
          `insert into asset(id,owner,object_key,media_type,bytes,checksum,state) values($1,$2,$3,'image/jpeg',10,'c','clean')`,
          [a, worker.p, 'k/' + a],
        )
      await q.query(
        `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'request',$3,'photo','customer'),($4,$5,'request',$3,'photo','private')`,
        [attPublic, asset1, reqId, attPrivate, asset2],
      )
      L.attachments.push(attPublic, attPrivate)
      const ids = {
        department: base,
        role: rSa,
        lookup: cat,
        service: svc,
        template: tpl,
        policy: pol,
        staff: worker.staff,
        task,
        exception_record: exc,
        attachment: attPublic,
      }
      app = await createApp()
      await app.listen(0, '127.0.0.1')
      const root = (await app.getUrl()) + '/api/v1'
      const ver = (id, type, u, extra = '') =>
        fetch(`${root}/records/${id}/version?target_type=${type}${extra}`, {
          headers: u ? { authorization: 'Bearer ' + u.token } : {},
        })
      const dbv = async (type, id) =>
        (await q.query(`select version from ${type} where id=$1`, [id])).rows[0].version

      // Access and validation.
      assert.equal((await ver(base, 'department')).status, 401)
      assert.equal((await ver(base, 'department', nobody)).status, 403)
      assert.equal((await ver(base, 'department', custA)).status, 403, 'customers see no master data')
      for (const bad of [
        `/records/x/version?target_type=department`,
        `/records/${base}/version`,
        `/records/${base}/version?target_type=planet`,
        `/records/${base}/version?target_type=department&x=1`,
        `/records/${base}/version?target_type=request`,
        `/records/${base}/version?target_type=leave_request`,
      ])
        assert.equal(
          (await fetch(root + bad, { headers: { authorization: 'Bearer ' + sa.token } })).status,
          400,
          bad,
        )
      assert.equal((await ver(randomUUID(), 'department', sa)).status, 404)
      assert.equal((await ver(base, 'role', sa)).status, 404, 'the type must match the record')

      // Organization scope reads every kind, and the number is the stored version.
      for (const [type, id] of Object.entries(ids)) {
        const r = await ver(id, type, sa)
        assert.equal(r.status, 200, type)
        const b = await r.json()
        assert.deepEqual(b, { version: await dbv(type, id) }, type)
        assert.equal(r.headers.get('etag'), `"${b.version}"`)
        assert.equal(r.headers.get('cache-control'), 'no-store')
      }
      await q.query(`update task set version=version+3 where id=$1`, [task])
      assert.equal(
        (await (await ver(task, 'task', sa)).json()).version,
        await dbv('task', task),
        'always the current one',
      )

      // Department scope: their department's records, and only where the grant is not organization-wide.
      assert.equal((await ver(worker.staff, 'staff', mgr)).status, 200)
      assert.equal((await ver(away.staff, 'staff', mgr)).status, 404, 'another department')
      assert.equal((await ver(task, 'task', mgr)).status, 200)
      assert.equal((await ver(exc, 'exception_record', mgr)).status, 200)
      assert.equal((await ver(base, 'department', mgr)).status, 404, 'master data is organization-wide')
      assert.equal((await ver(rSa, 'role', mgr)).status, 403, 'no grant for roles at all')
      assert.equal(
        (await ver(attPublic, 'attachment', mgr)).status,
        200,
        'their department holds a task on the request',
      )
      assert.equal(
        (await ver(attPrivate, 'attachment', mgr)).status,
        404,
        'but a private file stays private',
      )
      // Own, and direct reports.
      assert.equal((await ver(worker.staff, 'staff', worker)).status, 200)
      assert.equal((await ver(boss.staff, 'staff', worker)).status, 404)
      assert.equal((await ver(task, 'task', worker)).status, 200)
      assert.equal((await ver(task, 'task', away)).status, 404)
      assert.equal((await ver(worker.staff, 'staff', boss)).status, 200)
      assert.equal((await ver(away.staff, 'staff', boss)).status, 404)
      assert.equal((await ver(task, 'task', boss)).status, 200, 'a report holds it')
      // A command grant alone is enough to look up the record it changes.
      assert.equal((await ver(base, 'department', cmd)).status, 200)
      assert.equal((await ver(task, 'task', cmd)).status, 403)
      // Attachments follow visibility, for customers too.
      assert.equal((await ver(attPublic, 'attachment', custA)).status, 200)
      assert.equal((await ver(attPrivate, 'attachment', custA)).status, 404)
      assert.equal((await ver(attPublic, 'attachment', custB)).status, 404)
      assert.equal((await ver(attPrivate, 'attachment', worker)).status, 200, 'the uploader')
      assert.equal((await ver(attPrivate, 'attachment', away)).status, 404)
      // The number works as If-Match for the 02.04 edit.
      const v = (await (await ver(base, 'department', cmd)).json()).version
      const key = randomUUID()
      keys.push(key)
      const edit = (version) =>
        fetch(`${root}/records/${base}/metadata`, {
          method: 'PATCH',
          headers: {
            authorization: 'Bearer ' + cmd.token,
            'content-type': 'application/json',
            'idempotency-key': version === v ? key : (keys.push('k' + version), 'k' + version),
            'if-match': `"${version}"`,
          },
          body: JSON.stringify({ target_type: 'department', changes: { name_en: 'Renamed' } }),
        })
      assert.equal((await edit(v)).status, 200)
      assert.equal((await edit(v)).status, 200, 'replay')
      assert.equal((await edit(v + 5)).status, 412)
      assert.equal((await (await ver(base, 'department', cmd)).json()).version, v + 1)
      // Grants are live.
      await q.query(`update grant_rule set active=false where operation='get_staff_id' AND role=$1`, [
        rMgr,
      ])
      assert.equal((await ver(worker.staff, 'staff', mgr)).status, 403)
    } finally {
      if (app) await app.close()
      const run = (sql, p) => q.query(sql, p).catch(() => {})
      await run('delete from audit_event where target=any($1) OR actor=any($2)', [
        [base, other, ...L.attachments, ...assets, ...L.exceptions],
        made,
      ])
      await run('delete from attachment where id=any($1)', [L.attachments])
      await run('delete from asset where id=any($1)', [assets])
      await run('delete from exception_record where id=any($1)', [L.exceptions])
      await run('delete from task where id=any($1)', [L.tasks])
      await run('delete from request where id=any($1)', [L.requests])
      await run('delete from vehicle where id=any($1)', [L.vehicles])
      await run('delete from service where id=any($1)', [L.services])
      await run('delete from template where id=any($1)', [L.templates])
      await run('delete from policy where id=any($1)', [L.policies])
      await run('delete from lookup where id=any($1)', [lookups])
      await run('delete from dedup where key=any($1)', [keys])
      await run('delete from staff_role where role=any($1)', [roles])
      await run('delete from grant_rule where role=any($1)', [roles])
      await run('update staff set manager=null where actor=any($1)', [made])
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
