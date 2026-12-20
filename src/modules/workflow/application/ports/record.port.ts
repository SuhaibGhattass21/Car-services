import type { Receipt } from '../../../../shared/receipt'
import type { Archive, MetadataChange } from '../../domain/rules/record.rules'

/** Whose staff records the caller may edit: all, their department, themselves, or their direct reports. */
export type RecordReach = { all: boolean; department: boolean; own: boolean; related: boolean }
export type RecordOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_found' | 'stale' | 'invalid_state' | 'in_use' | 'no_change' }
export interface RecordPort {
  archive(i: {
    id: string
    value: Archive
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<RecordOutcome>
  metadata(i: {
    id: string
    value: MetadataChange
    version: number
    key: string
    requestHash: string
    actor: string
    reach: RecordReach
    correlation: string
  }): Promise<RecordOutcome>
}
