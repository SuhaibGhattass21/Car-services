import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type AuditEvent = {
  id: string
  version: number
  created_at: string
  updated_at: string
  actor?: string
  action: string
  target_type: string
  target: string
  before_data?: unknown
  after_data?: unknown
  reason?: string
  correlation: string
  occurred: string
}
export type AuditFilters = { actor?: string }

export function auditFiltersOf(q: Record<string, unknown>): AuditFilters {
  const f: AuditFilters = {}
  if (q.actor !== undefined) {
    if (typeof q.actor !== 'string' || !isUuid(q.actor)) throw new InvalidInput()
    f.actor = q.actor.toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const auditListing = (f: AuditFilters) => 'audit-events:' + JSON.stringify([f.actor])

/** Words that mark a secret or a personal contact. A key containing any of them is hidden, at any depth. */
const HIDDEN = new Set([
  'password',
  'secret',
  'token',
  'hash',
  'cipher',
  'digest',
  'otp',
  'credential',
  'authorization',
  'cookie',
  'pin',
  'key',
  'phone',
  'email',
  'contact',
  'login',
])
export const REDACTED = '[redacted]'
const hidden = (key: string) =>
  key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((w) => HIDDEN.has(w))
/** History is shown without secrets or personal contact details. Everything else is kept as written. */
export function redact(v: unknown, depth = 0): unknown {
  if (depth > 12) return REDACTED
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1))
  if (typeof v === 'object' && v !== null)
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, hidden(k) ? REDACTED : redact(x, depth + 1)]),
    )
  return v
}
