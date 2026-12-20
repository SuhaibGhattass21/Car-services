import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type NewTemplate,
  type TemplateFilters,
  type TemplateRecord,
} from '../../domain/rules/template.rules'

export type FieldRecord = {
  id: string
  code: string
  position: number
  label_en: string
  label_ar: string
  kind: string
  options?: string[]
  condition?: Record<string, unknown>
  required: boolean
  critical: boolean
}
/** Which templates an employee may read the fields of. */
export type FieldReach = { all: boolean; department: boolean; assigned: boolean }
export type TemplateOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'stale'
        | 'invalid_state'
        | 'duplicate'
        | 'bad_condition_form'
        | 'bad_department'
    }
  | { outcome: 'invalid'; problems: string[] }
  | { outcome: 'in_use'; users: string[] }
export interface TemplatePort {
  list(p: Page & { limit: number }, f: TemplateFilters): Promise<(TemplateRecord & { mark: string })[]>
  find(id: string): Promise<TemplateRecord | null>
  fields(
    id: string,
    p: Page & { limit: number },
    self: string,
    r: FieldReach,
  ): Promise<(FieldRecord & { mark: string })[] | null>
  create(i: {
    value: NewTemplate
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<TemplateOutcome>
  change(i: {
    action: 'publish' | 'retire'
    id: string
    version: number
    reason: string | null
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<TemplateOutcome>
}
