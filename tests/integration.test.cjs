require('./guard.cjs')
const { test, before, after } = require('node:test'),
  assert = require('node:assert/strict')
const { Connections } = require('../dist/platform/connections')
const { Client } = require('pg'),
  { dbConfig } = require('../dist/platform/config')
const { readFileSync } = require('node:fs'),
  { randomUUID } = require('node:crypto')
const c = new Connections()
before(async () => {
  await c.open()
})
after(async () => c.close())
const run = (s, args) => c.db.query(s, args)
test('runtime readiness and least privilege', async () => {
  assert(await c.ready())
  for (const sql of [
    'CREATE TABLE forbidden(id int)',
    'UPDATE schema_history SET name=name WHERE false',
    'DELETE FROM payment WHERE false',
    'UPDATE audit_event SET action=action WHERE false',
  ])
    await assert.rejects(run(sql), { code: '42501' })
})
test('live columns, types, nullability and foreign keys match every dictionary row', async () => {
  const read = (file) =>
    readFileSync('spec/reference/' + file + '.tsv', 'utf8')
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.split('\t'))
  const actual = await run(
    `select c.relname t,a.attname col,format_type(a.atttypid,a.atttypmod) ty,a.attnotnull nn from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname<>'schema_history' and a.attnum>0 and not a.attisdropped`,
  )
  const rows = read('fields')
  assert.equal(actual.length, rows.length)
  for (const [, t, col, ty, n] of rows)
    assert.deepEqual(
      actual.find((a) => a.t === t && a.col === col),
      {
        t,
        col,
        ty: ty
          .replace('timestamptz', 'timestamp with time zone')
          .replace('varchar', 'character varying')
          .replace(/^char\(/, 'character('),
        nn: n === 'NO',
      },
    )
  const keys = await run(
    `select child.relname t,a.attname col,parent.relname p from pg_constraint con join pg_class child on con.conrelid=child.oid join pg_class parent on con.confrelid=parent.oid join pg_attribute a on a.attrelid=child.oid and a.attnum=con.conkey[1] where con.contype='f' and child.relnamespace='public'::regnamespace`,
  )
  assert.deepEqual(
    keys.map((o) => [o.t, o.col, o.p].join('.')).sort(),
    read('relationships')
      .map((r) => r.slice(0, 3).join('.'))
      .sort(),
  )
})
test('two simultaneous claims get a single winner, rollback test data', async () => {
  const q = new Client(dbConfig('migrator'))
  await q.connect()
  const [dept, role, task] = [randomUUID(), randomUUID(), randomUUID()]
  try {
    await q.query(
      "insert into department(id,code,name_ar,name_en,active) values($1,$2,'ف','test',true)",
      [dept, dept],
    )
    await q.query("insert into role(id,code,department,label,active) values($1,$2,$3,'test',true)", [
      role,
      role,
      dept,
    ])
    await q.query(
      "insert into task(id,department,role,kind,target_type,target,state) values($1,$2,$3,'test','department',$2,'queued')",
      [task, dept, role],
    )
    const results = await Promise.all(
      [1, 2].map(() =>
        run(
          "UPDATE task SET state='claimed',version=version+1 WHERE id=$1 AND state='queued' AND version=1 RETURNING id",
          [task],
        ),
      ),
    )
    assert.equal(
      results.reduce((sum, r) => sum + r[1], 0),
      1,
    )
  } finally {
    for (const [t, id] of [
      ['task', task],
      ['role', role],
      ['department', dept],
    ])
      await q.query('DELETE FROM ' + t + ' WHERE id=$1', [id])
    await q.end()
  }
})
test('invalid reference, tracking and allocation rejected', async () => {
  await assert.rejects(
    run(
      "insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,'make','X',$2,'T','ت',true)",
      [randomUUID(), randomUUID()],
    ),
    { code: '23503' },
  )
  await assert.rejects(
    run("insert into tracking(id,device,authority,starts,state) values($1,'x',$2,now(),'active')", [
      randomUUID(),
      randomUUID(),
    ]),
    { code: '23514' },
  )
  await assert.rejects(
    run('insert into allocation(id,payment,amount) values($1,$2,1)', [randomUUID(), randomUUID()]),
    { code: '23514' },
  )
})
test('readiness fails if a grant is missing and recovers after repair', async () => {
  const q = new Client(dbConfig('migrator'))
  await q.connect()
  try {
    await q.query('REVOKE INSERT ON lookup FROM auto_app')
    assert.equal(await c.ready(), false)
  } finally {
    await q.query('GRANT INSERT ON lookup TO auto_app')
    await q.end()
  }
  assert(await c.ready())
})
