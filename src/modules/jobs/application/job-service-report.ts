import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'

/** One finished service, in words a customer can read. No costs, comments or workshop names. */
export type ServiceResult = {
  work: string
  service: string
  description: string
  tests: string
  parts: string[]
  evidence: string[]
}
export type ServiceReport = {
  id: string
  ref: string
  closed_at?: string
  completed_services: ServiceResult[]
  documents: string[]
}
export type ServiceReportRead = ServiceReport | 'not_found' | 'not_released'
export interface ServiceReportStore {
  report(job: string, principal: string): Promise<ServiceReportRead>
}
/** What the owner of a released job is told about the work that was done. */
export class ServiceReportService {
  constructor(private readonly store: ServiceReportStore) {}
  async read(actor: Actor, job: string) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const r = await this.store.report(job, actor.principal)
    if (r === 'not_found') throw new Denied(404, 'NOT_FOUND', 'Job not found')
    if (r === 'not_released') throw new Denied(409, 'NOT_RELEASED', 'The work has not been released yet')
    return r
  }
}
