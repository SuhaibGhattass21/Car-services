import { InvalidInput } from '../../../../shared/errors'

export const TRIAGE_OUTCOMES = ['required', 'complete', 'unneeded'] as const
export type RequestTriage = {
  verification: (typeof TRIAGE_OUTCOMES)[number]
  hazard: boolean
  notes: string
}
/** Operations records the contact outcome: whether verification is needed or done, whether there is a hazard, and why. */
export function requestTriageOf(body: unknown): RequestTriage {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['verification', 'hazard', 'notes'].includes(k)))
    throw new InvalidInput()
  if (!(TRIAGE_OUTCOMES as readonly string[]).includes(b.verification as string))
    throw new InvalidInput()
  if (typeof b.hazard !== 'boolean') throw new InvalidInput()
  if (typeof b.notes !== 'string' || b.notes.trim().length < 1 || b.notes.length > 2000)
    throw new InvalidInput()
  return {
    verification: b.verification as RequestTriage['verification'],
    hazard: b.hazard,
    notes: b.notes.trim(),
  }
}
