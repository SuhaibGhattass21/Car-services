import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type ReferenceMerge = { family: string; survivor: string; reason: string }
/** Proposed limit. Not approved policy. */
export const MAX_REASON = 500
export function referenceMergeOf(body: unknown): ReferenceMerge {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['family', 'survivor', 'reason'].includes(k))) throw new InvalidInput()
  if (typeof b.family !== 'string' || !/^[a-z][a-z0-9_]{1,39}$/.test(b.family)) throw new InvalidInput()
  if (typeof b.survivor !== 'string' || !isUuid(b.survivor)) throw new InvalidInput()
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > MAX_REASON)
    throw new InvalidInput()
  return { family: b.family, survivor: b.survivor.toLowerCase(), reason: b.reason.trim() }
}
