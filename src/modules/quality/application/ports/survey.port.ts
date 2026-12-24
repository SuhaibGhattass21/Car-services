import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { Survey, SurveyFilters, SurveyResponse } from '../../domain/rules/survey.rules'
import type { Reach } from './qc.port'

export type SurveyDone = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface SurveyPort {
  list(
    p: Page & { limit: number },
    f: SurveyFilters,
    self: string,
    r: Reach,
  ): Promise<(Survey & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Survey | null>
  respond(i: {
    id: string
    value: SurveyResponse
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<SurveyDone>
}
