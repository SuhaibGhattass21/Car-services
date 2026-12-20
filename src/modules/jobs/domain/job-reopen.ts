import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export function reopenOf(body: unknown) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'exception_id')) throw new InvalidInput()
  if (typeof b.exception_id !== 'string' || !isUuid(b.exception_id)) throw new InvalidInput()
  return { exception: b.exception_id.toLowerCase() }
}
