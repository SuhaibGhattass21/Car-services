import { InvalidInput } from './credentials'

export type Page = { limit: number; updated_after?: string; after?: [string, string] }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (s: string) => UUID.test(s)
export const isInstant = (s: string) =>
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.test(s) &&
  Number.isFinite(Date.parse(s))
/** Cursors are bound to a listing and its filters, so one cannot be replayed against another. */
export const cursorTag = (listing: string, updated_after?: string) =>
  JSON.stringify([listing, updated_after])
export const encodeCursor = (listing: string, p: Page, mark: string, id: string) =>
  Buffer.from(JSON.stringify([cursorTag(listing, p.updated_after), mark, id])).toString('base64url')
/** Parses limit, updated_after and cursor. Unknown or repeated parameters are rejected. */
export function pageOf(listing: string, input: Record<string, unknown>, extra: string[] = []): Page {
  if (
    Object.entries(input).some(
      ([k, v]) =>
        !['limit', 'updated_after', 'cursor', ...extra].includes(k) ||
        typeof v !== 'string' ||
        v.length > 512,
    )
  )
    throw new InvalidInput()
  const { limit = '30', updated_after, cursor } = input as Record<string, string | undefined>
  if (!/^([1-9]\d?|100)$/.test(limit) || (updated_after !== undefined && !isInstant(updated_after)))
    throw new InvalidInput()
  const page: Page = { limit: Number(limit), updated_after }
  if (cursor !== undefined) {
    try {
      const [tag, t, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString())
      if (
        tag !== cursorTag(listing, updated_after) ||
        typeof t !== 'string' ||
        !isInstant(t) ||
        typeof id !== 'string' ||
        !isUuid(id)
      )
        throw new InvalidInput()
      page.after = [t, id]
    } catch {
      throw new InvalidInput()
    }
  }
  return page
}
