import { type Page } from '../../../../shared/paging'
import { type IntakeQuestion, type Offering, type Vehicle } from '../../domain/rules/offering.rules'

export interface OfferingPort {
  /** Enabled services, optionally limited to those that fit the vehicle. */
  list(p: Page & { limit: number }, v: Vehicle): Promise<(Offering & { mark: string })[]>
  /** Questions of the service's published intake form, or null when the service is not offered. */
  questions(
    service: string,
    p: Page & { limit: number },
  ): Promise<(IntakeQuestion & { mark: string })[] | null>
}
