import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { JobNotFound } from '../../domain/errors/quality.errors'
import { jobWarrantyListing } from '../../domain/rules/job-warranty.rules'
import type { JobWarrantyPort } from '../ports/job-warranty.port'

/** The owner reads the provider coverage recorded for their job. */
export class JobWarrantyService {
  constructor(private readonly store: JobWarrantyPort) {}
  async list(actor: Actor, job: string, page: Page) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const rows = await this.store.list(job, actor.principal, { ...page, limit: page.limit + 1 })
    if (!rows) throw new JobNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...w }) => w),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(jobWarrantyListing(job), page, last.mark, last.id)
          : undefined,
    }
  }
}
