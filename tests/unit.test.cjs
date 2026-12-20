const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { queryOf } = require('../dist/modules/catalog/domain/rules/lookup.rules')
const { ListLookups } = require('../dist/modules/catalog/application/services/list-lookups.service')
const { files, matched } = require('../dist/database/migrations')
test('closed lookup family and parameter set', () => {
  for (const q of [
    {},
    { family: 'private' },
    { family: 'make', limit: '101' },
    { family: 'model', parent: 'bad' },
    { family: 'model', unknown: 'x' },
    { family: 'color', cursor: 'abc' },
    { family: ['color'] },
  ])
    assert.throws(() => queryOf(q))
})
test('project public fields and bind cursor to filters', async () => {
  const a = {
    id: require('node:crypto').randomUUID(),
    code: 'X',
    label_en: 'x',
    label_ar: 'س',
    mark: '2026-01-01T01:00:00.012345Z',
    hidden: 1,
  }
  const result = await new ListLookups({ read: async () => [a, a] }).execute(
    queryOf({ family: 'make', limit: '1' }),
  )
  assert.equal(result.items.length, 1)
  assert(!('hidden' in result.items[0]))
  const cursor = result.next_cursor
  assert.equal(queryOf({ family: 'make', cursor }).after[0], a.mark)
  assert.throws(() => queryOf({ family: 'color', cursor }))
})
test('history checksum rejects missing and changed migrations', () => {
  assert(matched(files))
  assert(!matched([]))
  assert(!matched(files.map((f) => ({ ...f, digest: 'edited' }))))
})
test('production refuses insecure database or Redis configuration', () => {
  const { dbConfig, redisOptions } = require('../dist/platform/config')
  Object.assign(process.env, {
    APP_ENV: 'production',
    DB_HOST: '127.0.0.1',
    DB_PORT: '5432',
    DB_TLS: 'false',
    DB_NAME: 'x',
    DB_APP_PASSWORD: 'test',
    REDIS_URL: 'redis://localhost',
  })
  assert.throws(() => dbConfig('app'), /TLS/)
  assert.throws(() => redisOptions(), /secure/)
  process.env.DB_TLS = 'true'
  assert.equal(dbConfig('app').ssl.rejectUnauthorized, true)
})
