import type { Receipt } from '../../../../shared/receipt'
import type { ReferenceMerge } from '../../domain/rules/reference-merge.rules'

export type MergeRefusal =
  'conflict' | 'not_found' | 'stale' | 'same' | 'family' | 'parent' | 'inactive' | 'unique'
export type MergeOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: MergeRefusal }
export interface ReferenceMergePort {
  merge(i: {
    id: string
    value: ReferenceMerge
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<MergeOutcome>
}
