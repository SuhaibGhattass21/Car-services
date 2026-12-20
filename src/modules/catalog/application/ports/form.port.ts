import type { Receipt } from '../../../../shared/receipt'
import type { FormLink, NewForm } from '../../domain/rules/form.rules'

/** What the caller may reach. A customer reaches only their own requests. */
export type FormReach = { customer: boolean; all: boolean; department: boolean; assigned: boolean }
export type FormOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'stale'
        | 'not_found'
        | 'unknown_template'
        | 'restricted'
        | 'context_required'
        | 'context_mismatch'
        | 'template_mismatch'
        | 'future_capture'
        | 'invalid_answers'
        | 'already_linked'
    }
export interface FormPort {
  create(i: {
    value: NewForm
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    reach: FormReach
    correlation: string
  }): Promise<FormOutcome>
  link(i: {
    id: string
    version: number
    value: FormLink
    key: string
    requestHash: string
    actor: string
    reach: FormReach
    correlation: string
  }): Promise<FormOutcome>
}
