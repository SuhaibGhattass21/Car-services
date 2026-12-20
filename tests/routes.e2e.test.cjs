require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { readFileSync, writeFileSync } = require('node:fs')
const { createApp } = require('../dist/main')

const SNAPSHOT = 'tests/snapshots/routes.txt'
const live = async () => {
  const app = await createApp()
  try {
    await app.init()
    const router = app.getHttpAdapter().getInstance()
    return (router.router ?? router._router).stack
      .filter((l) => l.route)
      .flatMap((l) => Object.keys(l.route.methods).map((m) => `${m.toUpperCase()} ${l.route.path}`))
      .sort()
  } finally {
    await app.close()
  }
}

test('route table matches the snapshot and the OpenAPI contract', { timeout: 30000 }, async () => {
  const routes = await live()
  assert.equal(new Set(routes).size, routes.length, 'a route is registered twice')
  if (process.env.UPDATE_SNAPSHOT === '1') writeFileSync(SNAPSHOT, routes.join('\n') + '\n')
  const expected = readFileSync(SNAPSHOT, 'utf8').trim().split(/\r?\n/)
  assert.deepEqual(
    routes,
    expected,
    'Routes changed. If intended, run with UPDATE_SNAPSHOT=1 and review the diff',
  )
  const api = JSON.parse(readFileSync('spec/contracts/openapi.json', 'utf8'))
  const contract = new Set(
    Object.entries(api.paths).flatMap(([p, ops]) =>
      Object.keys(ops)
        .filter((m) => ['get', 'post', 'put', 'patch', 'delete'].includes(m))
        .map((m) => `${m.toUpperCase()} /api/v1${p.replace(/\{(\w+)\}/g, ':$1')}`),
    ),
  )
  const unknown = routes.filter((r) => r.startsWith('GET /api/v1/health') === false && !contract.has(r))
  assert.deepEqual(unknown, [], 'routes missing from the OpenAPI contract')
})
