import { InvalidInput } from '../../../../shared/errors'

export type RequestDecision = { decision: 'accept' | 'decline'; reason?: string }
/** Operations accepts or declines a reviewed request. A decline must say why. */
export function requestDecisionOf(body: unknown): RequestDecision {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'decision' && k !== 'reason')) throw new InvalidInput()
  if (b.decision !== 'accept' && b.decision !== 'decline') throw new InvalidInput()
  let reason: string | undefined
  if (b.reason !== undefined) {
    if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 1000)
      throw new InvalidInput()
    reason = b.reason.trim()
  }
  if (b.decision === 'decline' && reason === undefined) throw new InvalidInput()
  return reason === undefined ? { decision: b.decision } : { decision: b.decision, reason }
}
