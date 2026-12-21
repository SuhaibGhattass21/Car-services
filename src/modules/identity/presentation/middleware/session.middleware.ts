import { randomUUID, timingSafeEqual } from 'node:crypto'
import { tokenHash } from '../../domain/rules/credentials.rules'
import type { SessionPort } from '../../application/ports/session.port'
import type { Actor } from '../../../../shared/actor'

type Req = {
  method: string
  headers: Record<string, string | string[] | undefined>
  actor?: Actor
}
type Res = {
  status(code: number): Res
  setHeader(name: string, value: string): void
  json(body: unknown): void
}
export const SESSION_COOKIE = 'session'
export const CSRF_COOKIE = 'csrf_token'
const SAFE = ['GET', 'HEAD', 'OPTIONS']

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
export function cookieOf(header: string | undefined, name: string) {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim()
  }
  return undefined
}
const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/**
 * Resolves the caller from a bearer token or the session cookie and sets req.actor. It never rejects on its own
 * for a missing or stale credential, because public routes must stay reachable. Handlers call requireActor.
 * Browser writes that rely on the cookie need an allow-listed Origin and a matching X-CSRF-Token header.
 */
export function sessionMiddleware(sessions: SessionPort, allowedOrigins: string[]) {
  const deny = (res: Res, status: number, code: string, message: string) => {
    res.status(status).json({ code, message, correlation: randomUUID() })
  }
  return async (req: Req, res: Res, next: (e?: unknown) => void) => {
    try {
      const auth = one(req.headers.authorization),
        bearer = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : undefined
      const cookie = cookieOf(one(req.headers.cookie), SESSION_COOKIE)
      const token = bearer || cookie
      if (!token || token.length > 200) return next()
      const via = bearer ? 'bearer' : 'cookie'
      const found = await sessions.find(tokenHash(token))
      if (!found) return next()
      if (via === 'cookie' && !SAFE.includes(req.method.toUpperCase())) {
        const origin = one(req.headers.origin),
          sent = one(req.headers['x-csrf-token']),
          paired = cookieOf(one(req.headers.cookie), CSRF_COOKIE)
        if (!origin || !allowedOrigins.includes(origin))
          return deny(res, 403, 'ORIGIN_NOT_ALLOWED', 'This origin may not make changes')
        if (!sent || !paired || !same(sent, paired))
          return deny(res, 403, 'CSRF_REJECTED', 'Missing or invalid CSRF token')
      }
      req.actor = { ...found, via }
      next()
    } catch {
      deny(res, 503, 'SESSION_UNAVAILABLE', 'Try again later')
    }
  }
}
