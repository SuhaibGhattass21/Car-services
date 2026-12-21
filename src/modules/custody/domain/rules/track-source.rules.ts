import { InvalidInput } from '../../../../shared/errors'

export const TRACK_SOURCE_KINDS = ['vehicle', 'unit'] as const
export type TrackSourceKind = (typeof TRACK_SOURCE_KINDS)[number]
export type NewTrackAuthority = { kind: TrackSourceKind; device: string; authority: string }
/** The approved device and the purpose it may be tracked for. Nothing else is accepted. */
export function trackAuthorityOf(body: unknown): NewTrackAuthority {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['kind', 'device', 'authority'].includes(k))) throw new InvalidInput()
  if (!(TRACK_SOURCE_KINDS as readonly string[]).includes(b.kind as string)) throw new InvalidInput()
  const text = (v: unknown, max: number) => {
    if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
    return v.trim()
  }
  return {
    kind: b.kind as TrackSourceKind,
    device: text(b.device, 200),
    authority: text(b.authority, 500),
  }
}
