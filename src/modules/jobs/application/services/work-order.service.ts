import { workOrderRefusal } from '../../domain/errors/jobs.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import type { NewWorkOrder } from '../../domain/rules/job-work-order.rules'
import { WorkOrderPort } from '../ports/work-order.port'
/** Operations plans work on one item of a job. It starts pending and keeps the item's service. */
export class WorkOrderService {
  constructor(
    private readonly store: WorkOrderPort,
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
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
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
    throw workOrderRefusal(out.outcome)
  }
}
