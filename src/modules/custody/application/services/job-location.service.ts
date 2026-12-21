import type { Actor } from '../../../../shared/actor'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import { RoleDenied } from '../../../../shared/errors'
import { JobNotFound } from '../../domain/errors/custody.errors'
import { STALE_AFTER_SECONDS } from '../../domain/rules/fleet-map.rules'
import type { HandoverWho } from '../ports/handover-read.port'
import type { JobLocationPort } from '../ports/job-location.port'

/** The customer side and Operations see where the job's own vehicle last was, and how fresh that is. */
export class JobLocationService {
  constructor(
    private readonly store: JobLocationPort,
    private readonly auth: Authorizer,
  ) {}
  async read(actor: Actor, job: string) {
    let w: HandoverWho
    if (actor.kind === 'customer') w = { all: false, department: false, assigned: false, customer: true }
    else {
      const scopes: Scope[] = await this.auth.scopes(actor.principal, 'get_jobs_id_location')
      w = {
        all: scopes.includes('organization'),
        department: scopes.includes('department'),
        assigned: scopes.includes('own') || scopes.includes('assigned'),
        customer: false,
      }
      if (!w.all && !w.department && !w.assigned) throw new RoleDenied()
    }
    const point = await this.store.locate(job, actor.principal, w, STALE_AFTER_SECONDS)
    if (!point) throw new JobNotFound()
    return point
  }
}
