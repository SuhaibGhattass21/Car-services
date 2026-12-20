import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { NewWorkOrder } from '../domain/job-work-order'
import type { JobReach } from './jobs'

export type WorkOrderRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'job_not_open'
  | 'invalid_item'
  | 'work_exists'
  | 'invalid_workshop'
  | 'invalid_due'
export type WorkOrderOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: WorkOrderRefusal }
export interface WorkOrderCreator {
  create(i: {
    job: string
    version: number
    value: NewWorkOrder
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<WorkOrderOutcome>
}
const REFUSALS: Record<WorkOrderRefusal, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Job not found'],
  stale: [412, 'STALE_VERSION', 'The job changed since you read it'],
  job_not_open: [409, 'JOB_NOT_OPEN', 'Work can only be added to a confirmed or active job'],
  invalid_item: [422, 'INVALID_ITEM', 'Choose an item on this job'],
  work_exists: [409, 'WORK_EXISTS', 'This item already has a work order that is not cancelled'],
  invalid_workshop: [422, 'INVALID_WORKSHOP', 'Choose an active workshop'],
  invalid_due: [422, 'INVALID_DUE', 'The due time must be in the future'],
}
/** Operations plans work on one item of a job. It starts pending and keeps the item's service. */
export class WorkOrderService {
  constructor(
    private readonly store: WorkOrderCreator,
    private readonly auth: Authorizer,
  ) {}
  async create(
    actor: Actor,
    job: string,
    version: number,
    v: NewWorkOrder,
    ctx: { key: string; correlation: string },
  ) {
    const scopes: Scope[] =
      actor.kind === 'customer'
        ? []
        : await this.auth.scopes(actor.principal, 'post_jobs_id_work_orders')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const out = await this.store.create({
      job,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['post_jobs_id_work_orders', actor.principal, job, String(version), JSON.stringify(v)].join(
            '\n',
          ),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
