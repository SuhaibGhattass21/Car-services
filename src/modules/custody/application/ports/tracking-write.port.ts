import type { Receipt } from '../../../../shared/receipt'
import type { EndTracking, NewTracking, Point } from '../../domain/rules/tracking.rules'
import type { CustodyReach } from './custody-read.port'

type Done = { outcome: 'done' | 'replay'; receipt: Receipt }
type Common = { principal: string; key: string; requestHash: string; correlation: string }

export type CreateTrackingRefusal =
  'conflict' | 'not_found' | 'invalid_authority' | 'invalid_association' | 'tracking_exists'
export type EndTrackingRefusal = 'conflict' | 'not_found' | 'stale' | 'already_ended'
export type PositionsRefusal =
  'conflict' | 'not_found' | 'device_not_bound' | 'already_ended' | 'authority_ended' | 'invalid_point'
export interface TrackingWritePort {
  create(
    i: Common & { value: NewTracking; reach: CustodyReach },
  ): Promise<Done | { outcome: CreateTrackingRefusal }>
  end(
    i: Common & { id: string; version: number; value: EndTracking; reach: CustodyReach },
  ): Promise<Done | { outcome: EndTrackingRefusal }>
  /** `session` is the caller's own session, whose device must be the one the tracking is bound to. */
  ingest(
    i: Common & { id: string; session: string; points: Point[] },
  ): Promise<Done | { outcome: PositionsRefusal }>
}
