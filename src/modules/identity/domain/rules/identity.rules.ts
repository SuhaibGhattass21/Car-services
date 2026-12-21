import { InvalidInput } from '../../../../shared/errors'

export type NewIdentity = { login: string; email: string; kind: 'staff' | 'contractor' }
export function identityOf(body: unknown): NewIdentity {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['login', 'email', 'kind'].includes(k))) throw new InvalidInput()
  if (typeof b.login !== 'string' || typeof b.email !== 'string') throw new InvalidInput()
  const login = b.login.trim().toLowerCase(),
    email = b.email.trim().toLowerCase()
  // Logins are compared case-insensitively at sign-in, so they are stored lower case.
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(login)) throw new InvalidInput()
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new InvalidInput()
  if (b.kind !== 'staff' && b.kind !== 'contractor') throw new InvalidInput()
  return { login, email, kind: b.kind }
}
export function disableOf(body: unknown): { reason: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'reason')) throw new InvalidInput()
  const reason = typeof b.reason === 'string' ? b.reason.trim() : ''
  if (reason.length < 1 || reason.length > 500) throw new InvalidInput()
  return { reason }
}
