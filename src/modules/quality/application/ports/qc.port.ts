import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { NewQc, QcReport } from '../../domain/rules/qc.rules'

export type Reach = { all: boolean; department: boolean; assigned: boolean }
export type CreateQcOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface QcPort {
  results(
    work: string,
    p: Page & { limit: number },
    self: string,
    r: Reach,
  ): Promise<(QcReport & { mark: string })[] | null>
  create(i: {
    work: string
    value: NewQc
    principal: string
    reach: Reach
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateQcOutcome>
}
