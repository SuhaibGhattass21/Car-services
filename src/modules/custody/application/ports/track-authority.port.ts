import type { Receipt } from '../../../../shared/receipt'
import type { NewTrackAuthority } from '../../domain/rules/track-source.rules'

export type TrackAuthorityRefusal = 'conflict' | 'not_found' | 'not_staff' | 'authority_exists'
export type TrackAuthorityOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: TrackAuthorityRefusal }
export interface TrackAuthorityPort {
  authorize(i: {
    target: string
    value: NewTrackAuthority
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<TrackAuthorityOutcome>
}
