import { type Page } from '../../../../shared/paging'
import type { IntakeQuestion } from '../../domain/rules/offering.rules'

export type EmergencyQuestion = Omit<IntakeQuestion, 'position'>
export interface EmergencyFormPort {
  /** Questions of the published intake forms of the request's services, or null when the request has no open emergency form. */
  questions(
    request: string,
    p: Page & { limit: number },
  ): Promise<(EmergencyQuestion & { mark: string })[] | null>
}
