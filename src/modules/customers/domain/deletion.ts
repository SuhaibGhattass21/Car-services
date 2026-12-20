import { InvalidInput } from '../../identity/domain/credentials'

/** Proposed limit. Not approved policy. */
export const MAX_REASON = 1000
export const DEFAULT_SUMMARY = 'Customer asked to delete their account'
export type DeletionRequest = { reason?: string }
export type Deletion = { id: string; ref: string; state: string; opened: string }
/** The body is optional. When there, it holds only a reason. */
export function deletionRequestOf(body: unknown): DeletionRequest {
  if (body === undefined || body === null) return {}
  if (typeof body !== 'object' || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'reason')) throw new InvalidInput()
  if (b.reason === undefined) return {}
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > MAX_REASON)
    throw new InvalidInput()
  return { reason: b.reason.trim() }
}
