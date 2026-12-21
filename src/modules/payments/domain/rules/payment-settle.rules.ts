import { InvalidInput } from '../../../../shared/errors'
import { allocationsOf, type AllocationInput } from './allocation.rules'

export type Allocate = { allocations: AllocationInput[] }
export function allocateOf(body: unknown): Allocate {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'allocations')) throw new InvalidInput()
  return { allocations: allocationsOf(b.allocations) }
}
export type Verdict =
  | { decision: 'verify'; allocations?: AllocationInput[]; reason?: string }
  | { decision: 'reject'; reason: string }
/** Finance checks the original transfer: accept it, optionally applying it, or reject it with a reason. */
export function verdictOf(body: unknown): Verdict {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['decision', 'reason', 'allocations'].includes(k)))
    throw new InvalidInput()
  let reason: string | undefined
  if (b.reason !== undefined) {
    if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 1000)
      throw new InvalidInput()
    reason = b.reason.trim()
  }
  if (b.decision === 'reject') {
    if (reason === undefined || b.allocations !== undefined) throw new InvalidInput()
    return { decision: 'reject', reason }
  }
  if (b.decision !== 'verify') throw new InvalidInput()
  const v: Verdict = { decision: 'verify' }
  if (b.allocations !== undefined) v.allocations = allocationsOf(b.allocations)
  if (reason !== undefined) v.reason = reason
  return v
}
