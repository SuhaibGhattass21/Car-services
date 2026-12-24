import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  ASSESS_CASE_REFUSALS,
  CLOSE_CASE_REFUSALS,
  CREATE_CASE_REFUSALS,
  RESOLVE_CASE_REFUSALS,
  SupportCaseNotFound,
  refusalOf,
} from '../../domain/errors/quality.errors'
import {
  caseListing,
  type CaseAssessment,
  type CaseFilters,
  type NewCase,
} from '../../domain/rules/support-case.rules'
import type { Reach } from '../ports/qc.port'
import type { CaseDone, SupportCasePort } from '../ports/support-case.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }
const receiptOf = (out: CaseDone, table: Record<string, ConstructorParameters<typeof DomainError>>) => {
  if (out.outcome === 'done' || out.outcome === 'replay')
    return (out as unknown as { receipt: { version: number } }).receipt
  throw refusalOf(table as never, out.outcome)
}

/** Customers and staff open cases; Customer Service and Operations assess, resolve and close them. */
export class SupportCaseService {
  constructor(
    private readonly store: SupportCasePort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  private common(actor: Actor, reach: Reach, ctx: Ctx, hash: string) {
    return {
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: hash,
      correlation: ctx.correlation,
    }
  }
  async list(actor: Actor, page: Page, filters: CaseFilters) {
    const r = await this.reach(actor, 'get_support_cases')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(caseListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_support_cases_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new SupportCaseNotFound()
    return x
  }
  async customerView(actor: Actor, id: string) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const x = await this.store.customerView(id, actor.principal)
    if (!x) throw new SupportCaseNotFound()
    return x
  }
  async create(actor: Actor, id: string, v: NewCase, ctx: Ctx) {
    const customer = actor.kind === 'customer'
    // A customer opens a case for themselves only; naming another customer is refused.
    if (customer && v.customer !== undefined)
      throw new DomainError('invalid', 'INVALID_INPUT', 'A customer opens a case for themselves')
    const reach = customer
      ? { all: false, department: false, assigned: false }
      : await this.reach(actor, 'post_support_cases')
    const hash = sha('post_support_cases', actor.principal, JSON.stringify(v))
    return receiptOf(
      await this.store.create({ ...this.common(actor, reach, ctx, hash), id, customer, value: v }),
      CREATE_CASE_REFUSALS,
    )
  }
  async assess(actor: Actor, id: string, version: number, v: CaseAssessment, ctx: Ctx) {
    const r = await this.reach(actor, 'post_support_cases_id_assess')
    const hash = sha(
      'post_support_cases_id_assess',
      actor.principal,
      id,
      String(version),
      JSON.stringify(v),
    )
    return receiptOf(
      await this.store.assess({ ...this.common(actor, r, ctx, hash), id, version, value: v }),
      ASSESS_CASE_REFUSALS,
    )
  }
  async resolve(actor: Actor, id: string, version: number, resolution: string, ctx: Ctx) {
    const r = await this.reach(actor, 'post_support_cases_id_resolve')
    const hash = sha('post_support_cases_id_resolve', actor.principal, id, String(version), resolution)
    return receiptOf(
      await this.store.resolve({ ...this.common(actor, r, ctx, hash), id, version, resolution }),
      RESOLVE_CASE_REFUSALS,
    )
  }
  async close(actor: Actor, id: string, version: number, outcome: string, ctx: Ctx) {
    const r = await this.reach(actor, 'post_support_cases_id_close')
    const hash = sha('post_support_cases_id_close', actor.principal, id, String(version), outcome)
    return receiptOf(
      await this.store.close({ ...this.common(actor, r, ctx, hash), id, version, outcome }),
      CLOSE_CASE_REFUSALS,
    )
  }
}
