import { JobNotFound } from '../../domain/errors/jobs.errors'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { ServiceReportPort } from '../ports/service-report.port'
/** What the owner of a released job is told about the work that was done. */
export class ServiceReportService {
  constructor(private readonly store: ServiceReportPort) {}
  async read(actor: Actor, job: string) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const r = await this.store.report(job, actor.principal)
    if (r === 'not_found') throw new JobNotFound()
    if (r === 'not_released')
      throw new DomainError('conflict', 'NOT_RELEASED', 'The work has not been released yet')
    return r
  }
}
