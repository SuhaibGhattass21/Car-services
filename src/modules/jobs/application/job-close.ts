import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { JobReach } from './jobs'

export type JobCloseRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'not_released'
  | 'open_work'
  | 'qc_pending'
  | 'open_hold'
  | 'open_balance'
  | 'custody_open'
export type JobCloseOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: JobCloseRefusal }
export interface JobClosures {
  close(i: {
    id: string
    version: number
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<JobCloseOutcome>
}
const REFUSALS: Record<JobCloseRefusal, [403 | 404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Job not found'],
  stale: [412, 'STALE_VERSION', 'The job changed since you read it'],
  not_released: [409, 'NOT_RELEASED', 'Release the job before closing it'],
  open_work: [422, 'OPEN_WORK', 'Every work order must be completed or cancelled'],
  qc_pending: [422, 'QC_PENDING', 'Completed work needs a passing quality check'],
  open_hold: [422, 'OPEN_HOLD', 'Clear every hold on the job first'],
  open_balance: [422, 'OPEN_BALANCE', 'Invoices and payments must be settled first'],
  custody_open: [422, 'CUSTODY_OPEN', 'The vehicle must be returned first'],
}
/** Closing a released job after its own checks. Operations only. */
export class JobCloseService {
  constructor(
    private readonly store: JobClosures,
    private readonly auth: Authorizer,
  ) {}
  async close(actor: Actor, id: string, version: number, ctx: { key: string; correlation: string }) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'post_jobs_id_close')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const out = await this.store.close({
      id,
      version,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_jobs_id_close', actor.principal, id, String(version)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
