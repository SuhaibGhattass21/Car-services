import { randomUUID } from 'node:crypto'
import { local } from './config'

/** Requests one client address may make in a minute. 0 turns a limit off. */
export type RateLimit = { perMinute: number; authPerMinute: number }

const count = (name: string, fallback: number, env: NodeJS.ProcessEnv) => {
  const raw = env[name]
  if (raw === undefined || raw.trim() === '') return fallback
  if (!/^\d{1,6}$/.test(raw.trim())) throw Error('Invalid ' + name)
  return Number(raw.trim())
}
/**
 * On by default where real people connect (staging and production) and off on a developer machine, where one
 * address runs every test. Either can be set by hand.
 */
export function rateLimitOf(env: NodeJS.ProcessEnv = process.env): RateLimit {
  const live = !local()
  return {
    perMinute: count('RATE_LIMIT_PER_MINUTE', live ? 600 : 0, env),
    authPerMinute: count('AUTH_RATE_LIMIT_PER_MINUTE', live ? 30 : 0, env),
  }
}
/**
 * How many proxies stand in front of the API and may be believed about the client address. 0 trusts none,
 * so a forged X-Forwarded-For is ignored. Behind one load balancer it is 1.
 */
export function trustProxyOf(env: NodeJS.ProcessEnv = process.env) {
  const raw = env.TRUST_PROXY
  if (raw === undefined || raw.trim() === '') return 0
  if (!/^\d$/.test(raw.trim())) throw Error('Invalid TRUST_PROXY')
  return Number(raw.trim())
}

/**
 * Where real people connect (staging and production) a bad setting stops the process at start, not at the first
 * use: a missing second-factor key would otherwise surface only when someone enrols, and a malformed origin
 * list would silently refuse every browser write. Nothing here is printed: only the name of the setting.
 */
export function assertSettings(env: NodeJS.ProcessEnv = process.env) {
  rateLimitOf(env)
  trustProxyOf(env)
  if (local()) return
  if (Buffer.from(env.MFA_KEY ?? '', 'base64').length !== 32) throw Error('Invalid MFA_KEY')
  for (const origin of (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean))
    if (!/^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(origin)) throw Error('Invalid ALLOWED_ORIGINS')
}

type Req = { ip?: string; method: string; path?: string; url?: string }
type Res = {
  status(code: number): Res
  setHeader(name: string, value: string): void
  json(body: unknown): void
}
/** Anything that can run a script against a counter, as the Redis client can. */
export type Counter = {
  eval(script: string, keys: number, ...args: (string | number)[]): Promise<unknown>
}
// Count a request and start the window on the first one, in one step so neither can be lost.
const BUMP = `local n=redis.call('INCR',KEYS[1]) if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end return n`
const WINDOW_SECONDS = 60
/** Sign-in, recovery and guest intake are reached without an account, so they get the stricter limit. */
const STRICT = ['/api/v1/auth/', '/api/v1/emergency']
const EXEMPT = '/api/v1/health'

/**
 * Limits requests per client address in a fixed one-minute window. Health probes are never limited. When
 * the counter is unavailable requests go through: losing the limit is better than losing the service.
 */
export function rateLimit(counter: Counter, limit: RateLimit, now: () => number = Date.now) {
  return async (req: Req, res: Res, next: (e?: unknown) => void) => {
    const path = (req.path ?? req.url ?? '').split('?')[0]
    if (path.startsWith(EXEMPT)) return next()
    const strict = STRICT.some((p) => path.startsWith(p))
    const max = strict ? limit.authPerMinute : limit.perMinute
    if (!max) return next()
    const t = now(),
      bucket = Math.floor(t / (WINDOW_SECONDS * 1000))
    let used: number
    try {
      used = Number(
        await counter.eval(
          BUMP,
          1,
          `rl:${strict ? 'auth' : 'all'}:${req.ip ?? 'unknown'}:${bucket}`,
          WINDOW_SECONDS * 2,
        ),
      )
    } catch {
      return next()
    }
    if (!(used > max)) return next()
    const wait = Math.max(1, Math.ceil(((bucket + 1) * WINDOW_SECONDS * 1000 - t) / 1000))
    res.setHeader('Retry-After', String(wait))
    res.status(429).json({
      code: 'RATE_LIMITED',
      message: 'Too many requests. Try again later',
      correlation: randomUUID(),
    })
  }
}
