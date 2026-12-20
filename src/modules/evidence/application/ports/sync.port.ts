import type { SyncEvent, SyncResult } from '../../domain/rules/sync.rules'

export type SyncOutcome =
  { outcome: 'done' | 'replay'; results: SyncResult[] } | { outcome: 'conflict' | 'not_found' }
export interface SyncPort {
  run(i: {
    principal: string
    session: string
    events: SyncEvent[]
    key: string
    requestHash: string
    correlation: string
  }): Promise<SyncOutcome>
}
