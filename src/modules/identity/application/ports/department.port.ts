import type { Department, NewDepartment } from '../../domain/rules/department.rules'
import { type Page } from '../../../../shared/paging'

export type Receipt = { id: string; version: number; state: string; correlation: string }
export interface Departments {
  list(p: Page & { limit: number }): Promise<(Department & { mark: string })[]>
  find(id: string): Promise<Department | null>
  create(i: {
    value: NewDepartment
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<{ outcome: 'created' | 'replay' | 'conflict' | 'duplicate'; receipt: Receipt }>
}
