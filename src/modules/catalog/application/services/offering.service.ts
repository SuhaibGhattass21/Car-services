import { ServiceNotFound } from '../../domain/errors/catalog.errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { offeringListing, questionListing, type Vehicle } from '../../domain/rules/offering.rules'
import { OfferingPort } from '../ports/offering.port'
/** The public service catalog. Only services that are fully configured and enabled are shown. */
export class OfferingService {
  constructor(private readonly store: OfferingPort) {}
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
    if (!rows) throw new ServiceNotFound()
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
