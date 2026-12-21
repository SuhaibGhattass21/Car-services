import { RequestNotFound } from '../../domain/errors/catalog.errors'
import { DomainError } from '../../../../shared/errors'
import type { Capabilities } from '../../../identity/application/ports/capability.port'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { emergencyListing } from '../../domain/rules/emergency-form.rules'
import { EmergencyFormPort } from '../ports/emergency-form.port'
/** The intake questionnaire a guest answers for their own emergency request. */
export class EmergencyFormService {
  constructor(
    private readonly store: EmergencyFormPort,
    private readonly capabilities: Capabilities,
  ) {}
  async questions(request: string, capability: string | undefined, page: Page) {
    const held = capability ? await this.capabilities.resolve(capability) : null
    if (!held)
      throw new DomainError('unauthenticated', 'UNAUTHENTICATED', 'A request capability is required')
    // A capability for another request must not reveal whether this one exists.
    if (held.request !== request) throw new RequestNotFound()
    const rows = await this.store.questions(request, { ...page, limit: page.limit + 1 })
    if (!rows) throw new RequestNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...q }) => q),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(emergencyListing(request), page, last.mark, last.id)
          : undefined,
    }
  }
}
