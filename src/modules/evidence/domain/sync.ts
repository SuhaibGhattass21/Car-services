import { InvalidInput } from '../../identity/domain/credentials'
import { isInstant, isUuid } from '../../identity/domain/paging'

/** Proposed limits. Not approved policy. */
export const MAX_SYNC_EVENTS = 50
export const MAX_SYNC_ASSETS = 20
export const SYNC_PURPOSE = 'field_evidence'
export const SYNC_SKEW_MINUTES = 5
export type SyncEvent = {
  client_id: string
  target: string
  version_seen: number
  captured: string
  assets: string[]
}
export type SyncResult = {
  client_id: string
  outcome: 'applied' | 'conflict' | 'rejected'
  current_version: number
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
export function syncOf(body: unknown): SyncEvent[] {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'events') || !Array.isArray(b.events)) throw new InvalidInput()
  if (b.events.length < 1 || b.events.length > MAX_SYNC_EVENTS) throw new InvalidInput()
  const seen = new Set<string>()
  return b.events.map((raw) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new InvalidInput()
    const e = raw as Record<string, unknown>
    const keys = ['client_id', 'target', 'version_seen', 'captured', 'assets']
    if (Object.keys(e).some((k) => !keys.includes(k)) || keys.some((k) => e[k] === undefined))
      throw new InvalidInput()
    if (
      typeof e.version_seen !== 'number' ||
      !Number.isInteger(e.version_seen) ||
      e.version_seen < 0 ||
      e.version_seen > 2147483647
    )
      throw new InvalidInput()
    if (typeof e.captured !== 'string' || !isInstant(e.captured)) throw new InvalidInput()
    if (!Array.isArray(e.assets) || e.assets.length < 1 || e.assets.length > MAX_SYNC_ASSETS)
      throw new InvalidInput()
    const assets = e.assets.map(id)
    if (new Set(assets).size !== assets.length) throw new InvalidInput()
    const client_id = id(e.client_id)
    if (seen.has(client_id)) throw new InvalidInput()
    seen.add(client_id)
    return {
      client_id,
      target: id(e.target),
      version_seen: e.version_seen,
      captured: new Date(e.captured).toISOString(),
      assets,
    }
  })
}
