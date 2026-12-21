import { reopenJobRefusal } from '../../domain/errors/jobs.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { JobReopenPort } from '../ports/reopen-job.port'
/** Reopening a closed job needs an applied authorization. The closing snapshot stays in the audit trail. */
export class JobReopenService {
  constructor(
    private readonly store: JobReopenPort,
    private readonly auth: Authorizer,
  ) {}
  async reopen(actor: Actor, job: string, exception: string, ctx: { key: string; correlation: string }) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'post_jobs_id_reopen')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.reopen({
      job,
      exception,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_jobs_id_reopen', actor.principal, job, exception].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw reopenJobRefusal(out.outcome)
  }
}
