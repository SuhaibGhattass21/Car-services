import type { Receipt } from '../../../../shared/receipt'
import type { EstimateInput } from '../../domain/rules/estimate-input.rules'

/** Which jobs a staff member reaches: all, or those they coordinate or hold a task on. */
export type QuoteReach = { all: boolean; department: boolean; assigned: boolean }
export type EstimateInputOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface EstimateInputPort {
  send(i: {
    job: string
    version: number
    value: EstimateInput
    principal: string
    reach: QuoteReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<EstimateInputOutcome>
}
