import { Denied } from '../../identity/application/staff-login'
import type { Capabilities } from '../../identity/application/capabilities'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { emergencyListing } from '../domain/emergency-form'
import type { IntakeQuestion } from '../domain/offering'

export type EmergencyQuestion = Omit<IntakeQuestion, 'position'>
export interface EmergencyForms {
  /** Questions of the published intake forms of the request's services, or null when the request has no open emergency form. */
  questions(
    request: string,
    p: Page & { limit: number },
  ): Promise<(EmergencyQuestion & { mark: string })[] | null>
}
/** The intake questionnaire a guest answers for their own emergency request. */
export class EmergencyFormService {
  constructor(
    private readonly store: EmergencyForms,
    private readonly capabilities: Capabilities,
  ) {}
  async questions(request: string, capability: string | undefined, page: Page) {
    const held = capability ? await this.capabilities.resolve(capability) : null
    if (!held) throw new Denied(401, 'UNAUTHENTICATED', 'A request capability is required')
    // A capability for another request must not reveal whether this one exists.
    if (held.request !== request) throw new Denied(404, 'NOT_FOUND', 'Request not found')
    const rows = await this.store.questions(request, { ...page, limit: page.limit + 1 })
    if (!rows) throw new Denied(404, 'NOT_FOUND', 'Request not found')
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
