import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  offeringListing,
  questionListing,
  type IntakeQuestion,
  type Offering,
  type Vehicle,
} from '../domain/offering'

export interface Offerings {
  /** Enabled services, optionally limited to those that fit the vehicle. */
  list(p: Page & { limit: number }, v: Vehicle): Promise<(Offering & { mark: string })[]>
  /** Questions of the service's published intake form, or null when the service is not offered. */
  questions(
    service: string,
    p: Page & { limit: number },
  ): Promise<(IntakeQuestion & { mark: string })[] | null>
}
/** The public service catalog. Only services that are fully configured and enabled are shown. */
export class OfferingService {
  constructor(private readonly store: Offerings) {}
  async list(page: Page, vehicle: Vehicle) {
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, vehicle)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...o }) => o),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(offeringListing(vehicle), page, last.mark, last.id)
          : undefined,
    }
  }
  async questions(service: string, page: Page) {
    const rows = await this.store.questions(service, { ...page, limit: page.limit + 1 })
    if (!rows) throw new Denied(404, 'NOT_FOUND', 'Service not found')
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...q }) => q),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(questionListing(service), page, last.mark, last.id)
          : undefined,
    }
  }
}
