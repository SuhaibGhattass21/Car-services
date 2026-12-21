import { InvalidInput } from '../../../../shared/errors'

export type SessionQuery = {
  principal: string
  limit: number
  updated_after?: string
  after?: [string, string]
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isDate = (s: string) =>
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.test(s) &&
  Number.isFinite(Date.parse(s))
/** The cursor is bound to the caller and the filters, so it cannot be replayed under other ones. */
export const cursorKey = (q: Pick<SessionQuery, 'principal' | 'updated_after'>) =>
  JSON.stringify([q.principal, q.updated_after])
export function sessionQueryOf(principal: string, input: Record<string, unknown>): SessionQuery {
  if (
    Object.entries(input).some(
      ([k, v]) =>
        !['limit', 'updated_after', 'cursor'].includes(k) || typeof v !== 'string' || v.length > 512,
    )
  )
    throw new InvalidInput()
  const { limit = '30', updated_after, cursor } = input as Record<string, string | undefined>
  if (!/^([1-9]\d?|100)$/.test(limit) || (updated_after !== undefined && !isDate(updated_after)))
    throw new InvalidInput()
  const q: SessionQuery = { principal, limit: Number(limit), updated_after }
  if (cursor !== undefined) {
    try {
      const [tag, t, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString())
      if (
        tag !== cursorKey(q) ||
        typeof t !== 'string' ||
        !isDate(t) ||
        typeof id !== 'string' ||
        !UUID.test(id)
      )
        throw new InvalidInput()
      q.after = [t, id]
    } catch {
      throw new InvalidInput()
    }
  }
  return q
}
