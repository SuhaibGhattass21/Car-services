import { InvalidInput } from '../../../../shared/errors'

export type ContactVerification = { method: 'manual' | 'otp'; evidence: string }
/** Staff record how the caller's contact was verified, and what they saw. */
export function contactVerificationOf(body: unknown): ContactVerification {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'method' && k !== 'evidence')) throw new InvalidInput()
  if (b.method !== 'manual' && b.method !== 'otp') throw new InvalidInput()
  if (typeof b.evidence !== 'string' || b.evidence.trim().length < 1 || b.evidence.length > 1000)
    throw new InvalidInput()
  return { method: b.method, evidence: b.evidence.trim() }
}
