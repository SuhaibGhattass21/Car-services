require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { createApp } = require('../dist/main')
const { Connections } = require('../dist/platform/connections')

const ip = () => '203.0.113.' + (1 + (randomBytes(1)[0] % 250)) // a documentation range, never a real client
const keep = {}
const setEnv = (o) => {
  for (const [k, v] of Object.entries(o)) {
    if (!(k in keep)) keep[k] = process.env[k]
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
}

test(
  'platform security: request limits, proxy trust, body size and headers',
  { timeout: 120000 },
  async () => {
    const conns = new Connections()
    await conns.open()
    const apps = []
    try {
      // The limiter counts what it is told is the client's address: here one proxy is trusted.
      setEnv({ RATE_LIMIT_PER_MINUTE: '5', AUTH_RATE_LIMIT_PER_MINUTE: '3', TRUST_PROXY: '1' })
      const proxied = await createApp()
      apps.push(proxied)
      await proxied.listen(0, '127.0.0.1')
      const base = (await proxied.getUrl()) + '/api/v1'
      const get = (path, from) =>
        fetch(base + path, from ? { headers: { 'x-forwarded-for': from } } : undefined)
      const a = ip(),
        b = ip() === a ? '203.0.113.251' : ip()

      for (let i = 0; i < 5; i++)
        assert.equal((await get('/me/cases', a)).status, 401, 'request ' + (i + 1))
      const blocked = await get('/me/cases', a)
      assert.equal(blocked.status, 429)
      assert.ok(
        Number(blocked.headers.get('retry-after')) >= 1 &&
          Number(blocked.headers.get('retry-after')) <= 60,
      )
      const body = await blocked.json()
      assert.equal(body.code, 'RATE_LIMITED')
      assert.ok(body.correlation)
      assert.equal(
        (await get('/me/cases', b)).status,
        401,
        'another client address has its own allowance',
      )
      // Probes are never limited, even from a client that is.
      for (let i = 0; i < 8; i++) assert.equal((await get('/health/ready', a)).status, 200)
      // Sign-in is limited more tightly, and apart from the rest.
      const c = ip() === a ? '203.0.113.252' : ip()
      const auth = (from) =>
        fetch(base + '/auth/staff', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': from },
          body: '{}',
        })
      for (let i = 0; i < 3; i++) assert.notEqual((await auth(c)).status, 429, 'attempt ' + (i + 1))
      assert.equal((await auth(c)).status, 429)
      assert.equal(
        (await get('/me/cases', c)).status,
        401,
        'ordinary calls still have their own allowance',
      )

      // The security headers come with every answer, and nothing names the server
      const h = (await get('/health/ready')).headers
      assert.equal(h.get('x-content-type-options'), 'nosniff')
      assert.ok(h.get('strict-transport-security'))
      assert.equal(h.get('x-powered-by'), null)
      assert.ok(h.get('x-frame-options') || h.get('content-security-policy'))

      // JSON bodies are capped: a little over the old default is fine, far over it is refused
      const post = (n) =>
        fetch(base + '/auth/staff', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': ip() },
          body: JSON.stringify({ login: 'x'.repeat(n) }),
        })
      assert.notEqual((await post(150_000)).status, 413)
      assert.equal((await post(300_000)).status, 413)

      // With no proxy trusted, a forged forwarded address changes nothing: everyone is one client
      await proxied.close()
      apps.length = 0
      for (const key of await conns.redis.keys('rl:*'))
        if (/:(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1):/.test(key)) await conns.redis.del(key)
      setEnv({ TRUST_PROXY: '0' })
      const direct = await createApp()
      apps.push(direct)
      await direct.listen(0, '127.0.0.1')
      const dbase = (await direct.getUrl()) + '/api/v1'
      for (let i = 0; i < 5; i++)
        assert.equal(
          (await fetch(dbase + '/me/cases', { headers: { 'x-forwarded-for': ip() } })).status,
          401,
        )
      assert.equal(
        (await fetch(dbase + '/me/cases', { headers: { 'x-forwarded-for': ip() } })).status,
        429,
        'a forged address does not buy a fresh allowance',
      )
    } finally {
      for (const app of apps) await app.close().catch(() => {})
      for (const key of await conns.redis.keys('rl:*').catch(() => []))
        if (/:(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1):/.test(key))
          await conns.redis.del(key).catch(() => {})
      await conns.close().catch(() => {})
      for (const [k, v] of Object.entries(keep)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  },
)
