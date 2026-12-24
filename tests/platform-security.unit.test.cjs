// The framework's own logger would print the caller faults this test provokes on purpose.
require('@nestjs/common').Logger.overrideLogger(false)
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { rateLimit, rateLimitOf, trustProxyOf, assertSettings } = require('../dist/platform/hardening')
const { UnhandledErrorFilter } = require('../dist/shared/unhandled-error.filter')
const { DomainError } = require('../dist/shared/errors')

/** A counter that behaves like the Redis script: count up, and forget a key after its window. */
const memory = () => {
  const m = new Map()
  const c = {
    calls: 0,
    fail: false,
    async eval(_script, _keys, key) {
      c.calls++
      if (c.fail) throw new Error('redis down')
      m.set(key, (m.get(key) ?? 0) + 1)
      return m.get(key)
    },
  }
  return c
}
const res = () => {
  const r = { code: 200, headers: {}, body: undefined }
  r.status = (c) => ((r.code = c), r)
  r.setHeader = (k, v) => (r.headers[k] = v)
  r.json = (b) => (r.body = b)
  return r
}
const hit = async (mw, ip, path = '/api/v1/jobs') => {
  const r = res()
  let went = false
  await mw({ ip, method: 'GET', path }, r, () => (went = true))
  return { went, r }
}

test('limits per client address and starts again in the next minute', async () => {
  let t = Date.UTC(2026, 0, 1, 0, 0, 10)
  const mw = rateLimit(memory(), { perMinute: 3, authPerMinute: 2 }, () => t)
  for (let i = 0; i < 3; i++) assert.equal((await hit(mw, '1.1.1.1')).went, true)
  const over = await hit(mw, '1.1.1.1')
  assert.equal(over.went, false)
  assert.equal(over.r.code, 429)
  assert.equal(over.r.body.code, 'RATE_LIMITED')
  assert.ok(over.r.body.correlation)
  assert.equal(over.r.headers['Retry-After'], '50') // the rest of this minute
  // Another address has its own count.
  assert.equal((await hit(mw, '2.2.2.2')).went, true)
  // The next minute is a new window.
  t += 60_000
  assert.equal((await hit(mw, '1.1.1.1')).went, true)
})

test('sign-in and guest intake have the stricter limit, probes have none', async () => {
  const mw = rateLimit(memory(), { perMinute: 100, authPerMinute: 2 }, () => 0)
  for (const path of ['/api/v1/auth/staff', '/api/v1/emergency']) {
    const ip = 'ip-' + path
    assert.equal((await hit(mw, ip, path)).went, true)
    assert.equal((await hit(mw, ip, path)).went, true)
    assert.equal((await hit(mw, ip, path)).r.code, 429, path)
  }
  // The two kinds are counted apart: sign-in attempts do not use up the ordinary allowance.
  assert.equal((await hit(mw, 'ip-/api/v1/auth/staff', '/api/v1/jobs')).went, true)
  for (let i = 0; i < 500; i++) assert.equal((await hit(mw, 'probe', '/api/v1/health/ready')).went, true)
  // A query string does not change which limit applies.
  assert.equal((await hit(mw, 'q', '/api/v1/auth/staff?x=1')).went, true)
})

test('a limit of zero is off, and a counter that is down lets requests through', async () => {
  const off = memory()
  const mw = rateLimit(off, { perMinute: 0, authPerMinute: 0 }, () => 0)
  for (let i = 0; i < 5; i++) assert.equal((await hit(mw, 'x')).went, true)
  assert.equal(off.calls, 0, 'nothing is counted when there is no limit')
  const down = memory()
  down.fail = true
  const tight = rateLimit(down, { perMinute: 1, authPerMinute: 1 }, () => 0)
  for (let i = 0; i < 4; i++) assert.equal((await hit(tight, 'x')).went, true)
})

test('settings: on by default where people connect, off on a developer machine, bad values refused', () => {
  const before = process.env.APP_ENV
  try {
    process.env.APP_ENV = 'production'
    assert.deepEqual(rateLimitOf({}), { perMinute: 600, authPerMinute: 30 })
    assert.deepEqual(rateLimitOf({ RATE_LIMIT_PER_MINUTE: '50', AUTH_RATE_LIMIT_PER_MINUTE: '0' }), {
      perMinute: 50,
      authPerMinute: 0,
    })
    process.env.APP_ENV = 'test'
    assert.deepEqual(rateLimitOf({}), { perMinute: 0, authPerMinute: 0 })
    assert.deepEqual(rateLimitOf({ RATE_LIMIT_PER_MINUTE: '9' }), { perMinute: 9, authPerMinute: 0 })
    for (const bad of ['-1', '1.5', 'abc', '9999999'])
      assert.throws(() => rateLimitOf({ RATE_LIMIT_PER_MINUTE: bad }), /Invalid/)
  } finally {
    if (before === undefined) delete process.env.APP_ENV
    else process.env.APP_ENV = before
  }
  assert.equal(trustProxyOf({}), 0)
  assert.equal(trustProxyOf({ TRUST_PROXY: '1' }), 1)
  for (const bad of ['-1', '10', 'yes', '1.5', 'true'])
    assert.throws(() => trustProxyOf({ TRUST_PROXY: bad }), /Invalid/)
})

const host = (req = { method: 'POST', baseUrl: '/api/v1/jobs', route: { path: '/:id/close' } }) => {
  const r = res()
  return { r, h: { switchToHttp: () => ({ getRequest: () => req, getResponse: () => r }) } }
}

test('an unexpected error is answered plainly and logged without its message', () => {
  const lines = []
  const original = console.error
  console.error = (l) => lines.push(l)
  try {
    const { r, h } = host()
    new UnhandledErrorFilter().catch(
      new TypeError('secret value 0100-123-4567 from the request body'),
      h,
    )
    assert.equal(r.code, 500)
    assert.equal(r.body.code, 'INTERNAL_ERROR')
    assert.ok(r.body.correlation)
    assert.ok(!JSON.stringify(r.body).includes('secret'))
    assert.equal(lines.length, 1)
    const log = JSON.parse(lines[0])
    assert.deepEqual(
      [log.level, log.event, log.error, log.method, log.route, log.correlation],
      ['error', 'unhandled_error', 'TypeError', 'POST', '/api/v1/jobs/:id/close', r.body.correlation],
    )
    assert.ok(!lines[0].includes('secret') && !lines[0].includes('0100'))
    // Something that is not even an Error is handled the same way.
    const again = host()
    new UnhandledErrorFilter().catch('just a string', again.h)
    assert.equal(again.r.code, 500)
    assert.equal(JSON.parse(lines[1]).error, 'NonError')
  } finally {
    console.error = original
  }
})

test('a fault of the caller, such as a body that is too large, is not a server error', () => {
  const original = console.error
  const lines = []
  console.error = (l) => lines.push(l)
  try {
    const replied = []
    const adapter = {
      reply: (_r, body, status) => replied.push([status, body]),
      isHeadersSent: () => false,
    }
    const r = res()
    const h = {
      switchToHttp: () => ({ getRequest: () => ({}), getResponse: () => r }),
      getArgByIndex: () => r,
    }
    const tooLarge = Object.assign(new Error('request entity too large'), { statusCode: 413 })
    new UnhandledErrorFilter(adapter).catch(tooLarge, h)
    assert.equal(replied[0][0], 413)
    assert.equal(lines.length, 0, 'a caller mistake is not logged as a server error')
    // A server-side status is still a fault of ours.
    const ours = host()
    new UnhandledErrorFilter(adapter).catch(Object.assign(new Error('x'), { statusCode: 502 }), ours.h)
    assert.equal(ours.r.code, 500)
    assert.equal(lines.length, 1)
  } finally {
    console.error = original
  }
})

test('a known failure keeps its usual answer', () => {
  const original = console.error
  const lines = []
  console.error = (l) => lines.push(l)
  try {
    const { r, h } = host()
    new UnhandledErrorFilter().catch(new DomainError('not_found', 'NOT_FOUND', 'Job not found'), h)
    assert.equal(r.code, 404)
    assert.equal(r.body.code, 'NOT_FOUND')
    assert.equal(lines.length, 0, 'an expected failure is not logged as an error')
  } finally {
    console.error = original
  }
})

test('staging and production refuse to start with a bad second-factor key or origin list', () => {
  const before = process.env.APP_ENV
  const key = Buffer.alloc(32, 7).toString('base64')
  try {
    for (const env of ['production', 'staging']) {
      process.env.APP_ENV = env
      assert.doesNotThrow(() =>
        assertSettings({
          MFA_KEY: key,
          ALLOWED_ORIGINS: 'https://app.example.com,https://a-b.example.com:8443',
        }),
      )
      assert.doesNotThrow(
        () => assertSettings({ MFA_KEY: key }),
        'no origins: every browser write is refused',
      )
      for (const bad of [
        undefined,
        '',
        'short',
        Buffer.alloc(31, 1).toString('base64'),
        Buffer.alloc(33, 1).toString('base64'),
      ])
        assert.throws(() => assertSettings({ MFA_KEY: bad }), /Invalid MFA_KEY/, String(bad))
      for (const origin of [
        'http://app.example.com',
        'https://app.example.com/',
        'https://app.example.com/path',
        'app.example.com',
        '*',
        'https://a.example.com, http://b.example.com',
      ])
        assert.throws(
          () => assertSettings({ MFA_KEY: key, ALLOWED_ORIGINS: origin }),
          /Invalid ALLOWED_ORIGINS/,
          origin,
        )
      assert.throws(() => assertSettings({ MFA_KEY: key, TRUST_PROXY: 'x' }), /Invalid TRUST_PROXY/)
      assert.throws(
        () => assertSettings({ MFA_KEY: key, RATE_LIMIT_PER_MINUTE: '-5' }),
        /Invalid RATE_LIMIT_PER_MINUTE/,
      )
    }
    // A developer machine may leave the key and origins out; bad numbers are still refused
    process.env.APP_ENV = 'test'
    assert.doesNotThrow(() => assertSettings({}))
    assert.throws(() => assertSettings({ TRUST_PROXY: 'x' }), /Invalid TRUST_PROXY/)
    // The error names the setting and never repeats its value
    process.env.APP_ENV = 'production'
    assert.throws(
      () => assertSettings({ MFA_KEY: 'not-the-secret-value-itself' }),
      (e) => e.message === 'Invalid MFA_KEY',
    )
  } finally {
    if (before === undefined) delete process.env.APP_ENV
    else process.env.APP_ENV = before
  }
})
