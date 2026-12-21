const { test } = require('node:test'),
  assert = require('node:assert/strict')
const c = require('../dist/modules/identity/domain/rules/credentials.rules')
test('login input is strict and normalized', () => {
  assert.deepEqual(c.loginOf({ login: ' Ann@Example.com ', password: 'x' }), {
    login: 'ann@example.com',
    password: 'x',
    second_factor: undefined,
  })
  for (const bad of [
    null,
    [],
    {},
    { login: 'a' },
    { login: 'a', password: 'b', role: 'x' },
    { login: 'a', password: 'b', second_factor: '12' },
  ])
    assert.throws(() => c.loginOf(bad), require('../dist/shared/errors').InvalidInput)
})
test('password hash verifies only the right password and unknown accounts take the same path', async () => {
  const h = await c.hashPassword('correct horse')
  assert(await c.checkPassword('correct horse', h))
  assert(!(await c.checkPassword('wrong', h)))
  assert(!(await c.checkPassword('anything', null)))
})
test('TOTP matches RFC 6238 vector and rejects drift beyond one step', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
  assert.equal(c.matchTotp(secret, '287082', 59000), 1)
  assert.equal(c.matchTotp(secret, '287082', 59000 + 90000), null)
})
test('sealed secret round trips and fails under another key', () => {
  const k1 = Buffer.alloc(32, 1).toString('base64'),
    k2 = Buffer.alloc(32, 2).toString('base64')
  const s = c.sealSecret('JBSWY3DPEHPK3PXP', k1)
  assert.equal(c.openSecret(s, k1), 'JBSWY3DPEHPK3PXP')
  assert.throws(() => c.openSecret(s, k2))
  assert.throws(() => c.sealSecret('x', undefined))
})
