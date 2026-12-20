import { createHash } from 'node:crypto'
import { encodeCursor, type Page } from '../../../shared/paging'
import {
  trainingListing,
  type NewTraining,
  type Training,
  type TrainingFilters,
} from '../domain/training'
import type { Authorizer, Scope } from '../../../shared/authorizer'
import type { Receipt } from '../../../shared/receipt'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

/** Which records a caller may read or manage: all, their department's, their direct reports', or their own. */
export type Reach = { all: boolean; department: boolean; reports: boolean; own: boolean }
export type TrainingOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'unknown_staff'
        | 'bad_proof'
        | 'stale'
        | 'invalid_state'
        | 'expiry_conflict'
        | 'no_proof'
        | 'expired'
        | 'self_verify'
    }
type Write = {
  id: string
  version: number
  key: string
  requestHash: string
  actor: string
  correlation: string
}
export interface Trainings {
  list(
    p: Page & { limit: number },
    f: TrainingFilters,
    self: string,
    r: Reach,
  ): Promise<(Training & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Training | null>
  create(i: {
    value: NewTraining
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    reach: Reach
    actor: string
    correlation: string
  }): Promise<TrainingOutcome>
  complete(i: Write & { completed: string; proof?: string }): Promise<TrainingOutcome>
  verify(i: Write & { reach: Reach }): Promise<TrainingOutcome>
}
const REFUSALS: Record<string, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Training record not found'],
  unknown_staff: [
    422,
    'UNKNOWN_STAFF',
    'The staff member does not exist, is inactive, or is outside your reach',
  ],
  bad_proof: [
    422,
    'INVALID_PROOF',
    'The proof file does not exist, is not scanned clean, or is not yours',
  ],
  stale: [412, 'STALE_VERSION', 'The record changed. Reload it and try again'],
  invalid_state: [409, 'INVALID_STATE', 'The record is not in a state that allows this'],
  expiry_conflict: [422, 'EXPIRY_BEFORE_COMPLETION', 'The completion is not before the expiry'],
  no_proof: [422, 'PROOF_REQUIRED', 'There is no proof to check'],
  expired: [422, 'ALREADY_EXPIRED', 'The record has already expired'],
  self_verify: [422, 'SELF_VERIFY', 'Someone else must verify your record'],
}
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const finish = (o: TrainingOutcome) => {
  if (o.outcome === 'done' || o.outcome === 'replay') return o.receipt
  const [status, code, message] = REFUSALS[o.outcome]
  throw new Denied(status, code, message)
}

/** Training, certificates and qualifications. HR manages, employees record their own completion. */
export class TrainingRecordService {
  constructor(
    private readonly store: Trainings,
    private readonly auth: Authorizer,
    private readonly now: () => number = Date.now,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      reports: scopes.includes('related') || scopes.includes('assigned'),
      own: scopes.includes('own'),
    }
    if (!r.all && !r.department && !r.reports && !r.own)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  /** Managing records is for HR and managers. An own-scope grant alone does not allow it. */
  private async manager(actor: Actor, operation: string): Promise<Reach> {
    const r = await this.reach(actor, operation)
    if (!r.all && !r.department && !r.reports)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return { ...r, own: false }
  }
  async list(actor: Actor, page: Page, filters: TrainingFilters) {
    const r = await this.reach(actor, 'get_trainings')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...t }) => t),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(trainingListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_trainings_id')
    const t = await this.store.find(id, actor.principal, r)
    if (!t) throw new Denied(404, 'NOT_FOUND', 'Training record not found')
    return t
  }
  private noFuture(at: string | undefined) {
    // A completion cannot be in the future.
    if (at && Date.parse(at) > this.now() + 60000)
      throw new Denied(422, 'FUTURE_TIME', 'Completion cannot be in the future')
  }
  async create(actor: Actor, v: NewTraining, ctx: { key: string; id: string; correlation: string }) {
    const reach = await this.manager(actor, 'post_trainings')
    this.noFuture(v.completed)
    return finish(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: sha([
          'post_trainings',
          v.staff,
          v.category,
          v.skill,
          v.trainer ?? '',
          v.completed ?? '',
          v.expires ?? '',
          v.proof ?? '',
        ]),
        receipt: {
          id: ctx.id,
          version: 1,
          state: v.completed ? 'completed' : 'assigned',
          correlation: ctx.correlation,
        },
        reach,
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  private write(
    actor: Actor,
    id: string,
    version: number,
    ctx: { key: string; correlation: string },
    op: string,
    parts: unknown[],
  ) {
    return {
      id,
      version,
      key: ctx.key,
      requestHash: sha([op, id, version, ...parts]),
      actor: actor.principal,
      correlation: ctx.correlation,
    }
  }
  async complete(
    actor: Actor,
    id: string,
    version: number,
    v: { completed: string; proof?: string },
    ctx: { key: string; correlation: string },
  ) {
    const r = await this.reach(actor, 'post_trainings_id_complete')
    if (!r.own) throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    this.noFuture(v.completed)
    return finish(
      await this.store.complete({
        ...this.write(actor, id, version, ctx, 'post_trainings_id_complete', [
          v.completed,
          v.proof ?? '',
        ]),
        ...v,
      }),
    )
  }
  async verify(actor: Actor, id: string, version: number, ctx: { key: string; correlation: string }) {
    const reach = await this.manager(actor, 'post_trainings_id_verify')
    return finish(
      await this.store.verify({
        ...this.write(actor, id, version, ctx, 'post_trainings_id_verify', []),
        reach,
      }),
    )
  }
}
