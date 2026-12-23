import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { RELEASE_JOB_REFUSALS, refusalOf } from '../../domain/errors/quality.errors'
import type { JobReleasePort } from '../ports/job-release.port'

/** Operations releases a finished job that has no vehicle in custody. */
export class JobReleaseService {
  constructor(
    private readonly store: JobReleasePort,
    private readonly auth: Authorizer,
  ) {}
  async release(actor: Actor, id: string, version: number, ctx: { key: string; correlation: string }) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'post_jobs_id_release')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.release({
      id,
      version,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_jobs_id_release', actor.principal, id, String(version)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(RELEASE_JOB_REFUSALS, out.outcome)
  }
}
