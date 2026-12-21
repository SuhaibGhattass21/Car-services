require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { dbConfig } = require('../dist/platform/config')
const { seedAdmin } = require('../dist/database/seed-admin')
const { checkPassword } = require('../dist/modules/identity/domain/rules/credentials.rules')
const { OPERATIONS } = require('../dist/platform/operations')

test('seed-admin creates one Super Admin that the authorizer accepts', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'sd' + randomBytes(4).toString('hex')
  const input = {
    login: 'root-' + tag,
    password: 'a-long-test-password-' + tag,
    phone: '+201000000009',
    name: 'Root',
    department: 'dept-' + tag,
    roleCode: 'sa-' + tag,
  }
  let made
  try {
    await q.connect()
    for (const bad of [{ login: 'X' }, { password: 'short' }, { phone: '0100' }, { name: ' ' }])
      await assert.rejects(seedAdmin(q, { ...input, ...bad }))
    made = await seedAdmin(q, input)
    const p = (
      await q.query('select state,kind,password_hash from principal where id=$1', [made.principal])
    ).rows[0]
    assert.deepEqual([p.state, p.kind], ['active', 'staff'])
    assert.ok(!p.password_hash.includes(input.password))
    assert.ok(await checkPassword(input.password, p.password_hash))
    assert.equal(
      (await q.query('select count(*)::int c from grant_rule where role=$1 AND active', [made.role]))
        .rows[0].c,
      OPERATIONS.length,
    )
    // The same query the Authorizer runs.
    const scopes = (
      await q.query(
        `select distinct g.scope from staff st join staff_role sr ON sr.staff=st.id AND sr.starts<=now() AND (sr.ends IS NULL OR sr.ends>now())
 join role r ON r.id=sr.role AND r.active join grant_rule g ON g.role=r.id AND g.active AND g.operation='post_roles' where st.actor=$1 AND st.active`,
        [made.principal],
      )
    ).rows
    assert.deepEqual(
      scopes.map((r) => r.scope),
      ['organization'],
    )
    await assert.rejects(seedAdmin(q, { ...input, login: 'other-' + tag }), /already exists/)
    assert.equal(
      (await q.query(`select count(*)::int c from principal where login like $1`, ['%-' + tag])).rows[0]
        .c,
      1,
    )
  } finally {
    const run = (s, a) => q.query(s, a).catch(() => {})
    if (made) {
      await run('delete from audit_event where actor=$1', [made.principal])
      await run('delete from staff_role where role=$1', [made.role])
      await run('delete from grant_rule where role=$1', [made.role])
      await run('delete from staff where id=$1', [made.staff])
      await run('delete from principal where id=$1', [made.principal])
      await run('delete from role where id=$1', [made.role])
    }
    await run('delete from department where code=$1', ['dept-' + tag])
    await q.end().catch(() => {})
  }
})
