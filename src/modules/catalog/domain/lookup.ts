export type Lookup = { id: string; code: string; label_en: string; label_ar: string; parent?: string }
export type Query = {
  family: string
  parent?: string
  limit: number
  updated_after?: string
  after?: [string, string]
}
/** Families the public may read. */
export const PUBLIC_FAMILIES = ['make', 'model', 'category', 'color']
export class InvalidQuery extends Error {}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function date(s: string) {
  return (
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.test(s) &&
    Number.isFinite(Date.parse(s))
  )
}
export function queryOf(input: Record<string, unknown>): Query {
  if (
    Object.entries(input).some(
      ([k, v]) =>
        !['family', 'parent', 'limit', 'updated_after', 'cursor'].includes(k) ||
        typeof v !== 'string' ||
        v.length > 512,
    )
  )
    throw new InvalidQuery()
  const { family, parent, limit = '30', updated_after, cursor } = input as Record<string, string>
  if (
    !PUBLIC_FAMILIES.includes(family) ||
    !/^([1-9]\d?|100)$/.test(limit) ||
    (parent !== undefined && !uuid.test(parent)) ||
    (updated_after !== undefined && !date(updated_after))
  )
    throw new InvalidQuery()
  const q: Query = { family, parent, limit: Number(limit), updated_after }
  if (cursor !== undefined) {
    try {
      const [tag, t, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString())
      if (
        tag !== key(q) ||
        typeof t !== 'string' ||
        typeof id !== 'string' ||
        !date(t) ||
        !uuid.test(id)
      )
        throw new InvalidQuery()
      q.after = [t, id]
    } catch {
      throw new InvalidQuery()
    }
  }
  return q
}
export function key(q: Query) {
  return JSON.stringify([q.family, q.parent, q.updated_after])
}
