import type { Page } from '../../../../shared/paging'
import type {
  Diagnosis,
  DiagnosisCost,
  DiagnosisFilters,
  TechnicalReview,
} from '../../domain/rules/diagnosis.rules'

/** Which jobs a staff member reaches: all, or those they coordinate or hold a task on. */
export type WorkshopReach = { all: boolean; department: boolean; assigned: boolean }
export interface DiagnosisReadPort {
  list(
    p: Page & { limit: number },
    f: DiagnosisFilters,
    self: string,
    r: WorkshopReach,
  ): Promise<(Diagnosis & { mark: string })[]>
  find(id: string, self: string, r: WorkshopReach): Promise<Diagnosis | null>
  cost(id: string, self: string, r: WorkshopReach): Promise<DiagnosisCost | null>
  review(id: string, self: string, r: WorkshopReach): Promise<TechnicalReview | null>
}
