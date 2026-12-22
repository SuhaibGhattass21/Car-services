require('./guard.cjs')
const { test, before, after } = require('node:test'),
  assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { Connections } = require('../dist/platform/connections')

const c = new Connections()
before(async () => c.open())
after(async () => c.close())

const dictionary = () =>
  readFileSync('spec/reference/fields.tsv', 'utf8')
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.split('\t'))
const norm = (t) =>
  t
    .replace('timestamptz', 'timestamp with time zone')
    .replace('varchar', 'character varying')
    .replace(/^char\(/, 'character(')

test('every registered entity maps its table exactly: columns, types and nullability', async () => {
  const fields = dictionary()
  const live = await c.db.query(
    `select c.relname t,a.attname col,format_type(a.atttypid,a.atttypmod) ty,a.attnotnull nn from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and c.relkind='r' and a.attnum>0 and not a.attisdropped`,
  )
  for (const meta of c.db.entityMetadatas) {
    const table = meta.tableName
    const expected = fields.filter((f) => f[1] === table)
    assert(expected.length > 0, `${meta.name}: table ${table} is not in fields.tsv`)
    assert.deepEqual(
      meta.columns.map((x) => x.databaseName).sort(),
      expected.map((f) => f[2]).sort(),
      `${meta.name}: columns differ from fields.tsv`,
    )
    for (const col of meta.columns) {
      const row = live.find((l) => l.t === table && l.col === col.databaseName)
      assert(row, `${meta.name}.${col.databaseName} is not in the database`)
      assert.equal(
        col.isNullable,
        !row.nn,
        `${meta.name}.${col.databaseName} nullability differs from the database`,
      )
      const type = norm(expected.find((f) => f[2] === col.databaseName)[3])
      const mapped =
        typeof col.type === 'string'
          ? col.type
          : col.type === Number
            ? 'integer'
            : col.type === Date
              ? 'timestamptz'
              : String(col.type)
      assert.equal(
        norm(
          mapped === 'int4'
            ? 'integer'
            : mapped === 'varchar' && col.length
              ? `varchar(${col.length})`
              : mapped === 'char' && col.length
                ? `char(${col.length})`
                : mapped === 'numeric' && col.precision
                  ? `numeric(${col.precision},${col.scale})`
                  : mapped,
        ),
        type,
        `${meta.name}.${col.databaseName} is mapped as ${mapped}, the dictionary says ${type}`,
      )
      assert.equal(
        type,
        row.ty,
        `fields.tsv type of ${table}.${col.databaseName} differs from the database`,
      )
    }
  }
})

test('the registered entities cover the tables of restructured modules', () => {
  const tables = c.db.entityMetadatas.map((m) => m.tableName).sort()
  for (const t of [
    'address',
    'answer',
    'appointment',
    'approval',
    'asset',
    'attachment',
    'audit_event',
    'bundle_item',
    'challenge',
    'customer',
    'delegation_intent',
    'eligibility',
    'exception_record',
    'fee_component',
    'fee_offer',
    'history_share',
    'interaction',
    'invitation',
    'job',
    'job_hold',
    'lookup',
    'ownership',
    'policy',
    'principal',
    'question',
    'representative',
    'request',
    'request_item',
    'service',
    'session_record',
    'submission',
    'sync_item',
    'task',
    'task_link',
    'template',
    'transition',
    'triage',
    'vehicle',
    'work_order',
    'department',
    'role',
    'grant_rule',
    'staff_role',
    'staff',
    'attendance',
    'shift',
    'leave_request',
    'training',
    'evaluation',
    'delegation',
    'payment',
    'allocation',
    'district',
    'team',
    'team_member',
    'fleet_unit',
    'dispatch',
    'delay',
    'field_report',
    'fleet_event',
    'custody',
    'handover',
    'leg',
    'tracking',
    'position',
    'location_authority',
    'signature',
    'diagnosis',
    'repair_log',
    'internal_feedback',
    'resource',
    'reservation',
    'provider',
    'compatibility',
  ])
    assert(tables.includes(t), `${t} has no entity`)
})
test('the dictionary names a live table for every row', async () => {
  const tables = new Set(
    (
      await c.db.query(
        `select relname from pg_class where relnamespace='public'::regnamespace and relkind='r'`,
      )
    ).map((r) => r.relname),
  )
  for (const [, t] of dictionary()) assert(tables.has(t), `${t} is missing from the database`)
})
