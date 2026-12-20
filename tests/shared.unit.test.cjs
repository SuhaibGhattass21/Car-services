const test = require('node:test')
const assert = require('node:assert/strict')
const { Denied, InvalidInput, Unauthenticated } = require('../dist/shared/errors')
const { pageOf, encodeCursor } = require('../dist/shared/paging')
const { versionOf, problem } = require('../dist/shared/http')
const { requireActor } = require('../dist/shared/actor')

test('paging rejects unknown parameters and binds cursors to the listing', () => {
  assert.deepEqual(pageOf('a', {}), { limit: 30, updated_after: undefined })
  assert.throws(() => pageOf('a', { x: '1' }), InvalidInput)
  assert.throws(() => pageOf('a', { limit: '101' }), InvalidInput)
  const cursor = encodeCursor(
    'a',
    { limit: 5 },
    '2026-01-01T00:00:00Z',
    '11111111-1111-4111-8111-111111111111',
  )
  assert.deepEqual(pageOf('a', { cursor }).after, [
    '2026-01-01T00:00:00Z',
    '11111111-1111-4111-8111-111111111111',
  ])
  assert.throws(() => pageOf('b', { cursor }), InvalidInput)
})

test('If-Match parsing and problem mapping', () => {
  assert.equal(versionOf('"3"'), 3)
  assert.equal(versionOf('3'), undefined)
  assert.equal(problem(new Denied(409, 'X', 'm'), 'c').getStatus(), 409)
  assert.equal(problem(new Unauthenticated(), 'c').getStatus(), 401)
  const other = new Error('x')
  assert.equal(problem(other, 'c'), other)
})

test('requireActor refuses a request without a session', () => {
  assert.throws(() => requireActor({}), Unauthenticated)
  const actor = { principal: 'p' }
  assert.equal(requireActor({ actor }), actor)
})
