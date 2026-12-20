import { encodeCursor, type Page } from '../../../shared/paging'
import { requireScope, type Authorizer } from '../../../shared/authorizer'
import type { Actor } from '../../../shared/actor'

export type OwnTraining = {
  id: string
  category: 'onboarding' | 'training' | 'certificate' | 'qualification'
  skill: string
  completed?: string
  expires?: string
  state: 'assigned' | 'completed' | 'verified' | 'expired'
}
export interface TrainingBook {
  /** The caller's own records, oldest change first. `mark` is the change time for paging. */
  own(p: Page & { limit: number }, self: string): Promise<(OwnTraining & { mark: string })[]>
}
/** An employee's own training, certificates and qualifications. */
export class TrainingService {
  constructor(
    private readonly store: TrainingBook,
    private readonly auth: Authorizer,
  ) {}
  async mine(actor: Actor, page: Page) {
    await requireScope(this.auth, actor, 'get_me_training', 'own')
    const rows = await this.store.own({ ...page, limit: page.limit + 1 }, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...t }) => t),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor('me-training', page, last.mark, last.id)
          : undefined,
    }
  }
}
