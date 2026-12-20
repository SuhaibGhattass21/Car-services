require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { createApp } = require('../dist/main')

test('health probes answer without a session', { timeout: 25000 }, async () => {
  const app = await createApp()
  try {
    await app.listen(0, '127.0.0.1')
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/v1/health`
    const live = await fetch(base + '/live')
    assert.equal(live.status, 200)
    assert.deepEqual(await live.json(), { live: true })
    const ready = await fetch(base + '/ready')
    assert.equal(ready.status, 200)
    assert.deepEqual(await ready.json(), { ready: true })
  } finally {
    await app.close()
  }
})
