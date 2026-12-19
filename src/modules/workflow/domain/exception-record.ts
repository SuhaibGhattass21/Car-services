import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'
import { APPROVAL_TARGETS } from './approval'

export const EXCEPTION_STATES = ['pending', 'approved', 'rejected', 'applied'] as const
export type ExceptionState = (typeof EXCEPTION_STATES)[number]
/** Missing GPS or photo: one approving manager is enough. Never usable for a signature or a payment gate. */
export const MANAGER_ACTIONS = ['missing_pin', 'missing_photo']
export type NewException = {
  target_type: string
  target: string
  revision: number
  action: string
  reason: string
  evidence?: string
}
export type ExceptionRecord = NewException & {
  id: string
  version: number
  created_at: string
  updated_at: string
  requester: string
  state: ExceptionState
}
export type ExceptionFilters = { requester?: string; evidence?: string; state?: ExceptionState }

const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
export function exceptionOf(body: unknown): NewException {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (
    Object.keys(b).some(
      (k) => !['target_type', 'target', 'revision', 'action', 'reason', 'evidence'].includes(k),
    )
  )
    throw new InvalidInput()
  if (typeof b.target_type !== 'string' || !(b.target_type in APPROVAL_TARGETS)) throw new InvalidInput()
  if (
    typeof b.revision !== 'number' ||
    !Number.isInteger(b.revision) ||
    b.revision < 0 ||
    b.revision > 2147483647
  )
    throw new InvalidInput()
  if (typeof b.action !== 'string' || !/^[a-z][a-z0-9_]{1,39}$/.test(b.action)) throw new InvalidInput()
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 1000)
    throw new InvalidInput()
  const v: NewException = {
    target_type: b.target_type,
    target: id(b.target),
    revision: b.revision,
    action: b.action,
    reason: b.reason.trim(),
  }
  if (b.evidence !== undefined) v.evidence = id(b.evidence)
  return v
}
export function exceptionFiltersOf(q: Record<string, unknown>): ExceptionFilters {
  const f: ExceptionFilters = {}
  if (q.requester !== undefined) f.requester = id(q.requester)
  if (q.evidence !== undefined) f.evidence = id(q.evidence)
  if (q.state !== undefined) {
    if (!EXCEPTION_STATES.includes(q.state as ExceptionState)) throw new InvalidInput()
    f.state = q.state as ExceptionState
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const exceptionListing = (f: ExceptionFilters) =>
  'exception-records:' + JSON.stringify([f.requester, f.evidence, f.state])
