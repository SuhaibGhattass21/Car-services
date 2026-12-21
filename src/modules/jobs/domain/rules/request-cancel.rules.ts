import { InvalidInput } from '../../../../shared/errors'

export type Cancellation = { reason: string }
/** A request is cancelled with a reason. Nothing else is accepted. */
export function cancellationOf(body: unknown): Cancellation {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'reason')) throw new InvalidInput()
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 1000)
    throw new InvalidInput()
  return { reason: b.reason.trim() }
}
