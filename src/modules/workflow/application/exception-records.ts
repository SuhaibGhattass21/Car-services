import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  exceptionListing,
  type ExceptionFilters,
  type ExceptionRecord,
  type NewException,
} from '../domain/exception-record'

/** Whose exception records the caller may see: by requester's department, direct reports, or their own. */
export type ExceptionReach = { all: boolean; department: boolean; own: boolean; related: boolean }
export type ExceptionOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'stale'
        | 'unknown_target'
        | 'stale_revision'
        | 'bad_evidence'
        | 'duplicate'
        | 'invalid_state'
        | 'self_apply'
        | 'votes_missing'
    }
export interface ExceptionRecords {
  list(
    p: Page & { limit: number },
    f: ExceptionFilters,
    self: string,
    r: ExceptionReach,
  ): Promise<(ExceptionRecord & { mark: string })[]>
  find(id: string, self: string, r: ExceptionReach): Promise<ExceptionRecord | null>
  create(i: {
    value: NewException
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<ExceptionOutcome>
  apply(i: {
    id: string
    version: number
    key: string
    requestHash: string
    actor: string
    reach: ExceptionReach
    correlation: string
  }): Promise<ExceptionOutcome>
}
const REFUSALS: Record<string, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Exception record not found'],
  stale: [412, 'STALE_VERSION', 'The exception record changed since you read it'],
  unknown_target: [422, 'UNKNOWN_TARGET', 'The record the exception is for does not exist'],
  stale_revision: [409, 'STALE_REVISION', 'The record changed since the exception was asked for'],
  bad_evidence: [422, 'INVALID_EVIDENCE', 'The evidence must be a clean file you own'],
  duplicate: [409, 'DUPLICATE_PENDING', 'The same exception is already waiting for a decision'],
  invalid_state: [409, 'INVALID_STATE', 'The exception record is not waiting for a decision'],
  self_apply: [422, 'SELF_APPLY', 'You cannot apply an exception you asked for'],
  votes_missing: [422, 'VOTES_MISSING', 'The votes this exception needs are not all in'],
}
/** Overrides that need a reason and independent votes before they are used once. */
export class ExceptionRecordService {
  constructor(
    private readonly store: ExceptionRecords,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<ExceptionReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      own: scopes.includes('own') || scopes.includes('assigned'),
      related: scopes.includes('related'),
    }
    if (!r.all && !r.department && !r.own && !r.related)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  private done(out: ExceptionOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
  async list(actor: Actor, page: Page, filters: ExceptionFilters) {
    const r = await this.reach(actor, 'get_exception_records')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...e }) => e),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(exceptionListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_exception_records_id')
    const e = await this.store.find(id, actor.principal, r)
    if (!e) throw new Denied(404, 'NOT_FOUND', 'Exception record not found')
    return e
  }
  async create(actor: Actor, v: NewException, ctx: { key: string; id: string; correlation: string }) {
    await this.reach(actor, 'post_exception_records')
    return this.done(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update(['post_exception_records', actor.principal, JSON.stringify(v)].join('\n'))
          .digest('hex'),
        receipt: { id: ctx.id, version: 1, state: 'pending', correlation: ctx.correlation },
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  async apply(actor: Actor, id: string, version: number, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_exception_records_id_apply')
    return this.done(
      await this.store.apply({
        id,
        version,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update(['post_exception_records_id_apply', actor.principal, id, String(version)].join('\n'))
          .digest('hex'),
        actor: actor.principal,
        reach,
        correlation: ctx.correlation,
      }),
    )
  }
}
