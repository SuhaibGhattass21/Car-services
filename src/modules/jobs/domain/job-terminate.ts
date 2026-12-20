import { InvalidInput } from '../../identity/domain/credentials'

export type Termination = { reason: string }
export function terminationOf(body: unknown): Termination {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'reason')) throw new InvalidInput()
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 1000)
    throw new InvalidInput()
  return { reason: b.reason.trim() }
}
