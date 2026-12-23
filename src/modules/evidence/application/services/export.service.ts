import { createHash } from 'node:crypto'
import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { EXPORT_REFUSALS, ExportNotFound } from '../../domain/errors/evidence.errors'
import { EXPORT_REPORTS, type NewExport } from '../../domain/rules/export.rules'
import type { ExportPort } from '../ports/export.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** Executives, managers and Finance ask for a report file; it covers only what they can already read. */
export class ExportService {
  constructor(
    private readonly store: ExportPort,
    private readonly auth: Authorizer,
  ) {}
  private async allowed(actor: Actor, operation: string, report: string) {
    if (actor.kind === 'customer') throw new RoleDenied()
    // The export operation itself, and the read right of the report it asks for.
    for (const op of [operation, EXPORT_REPORTS[report]])
      if (!(await this.auth.scopes(actor.principal, op)).length) throw new RoleDenied()
  }
  async create(actor: Actor, v: NewExport, ctx: { key: string; id: string; correlation: string }) {
    await this.allowed(actor, 'post_exports', v.report)
    const out = await this.store.create({
      principal: actor.principal,
      key: ctx.key,
      requestHash: sha('post_exports', actor.principal, JSON.stringify(v)),
      correlation: ctx.correlation,
      id: ctx.id,
      value: v,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw new DomainError(...EXPORT_REFUSALS[out.outcome])
  }
  async status(actor: Actor, id: string) {
    if (
      actor.kind === 'customer' ||
      !(await this.auth.scopes(actor.principal, 'get_exports_id_status')).length
    )
      throw new RoleDenied()
    const x = await this.store.status(id, actor.principal)
    if (!x) throw new ExportNotFound()
    // Grants are checked now, not when the export was asked for.
    await this.allowed(actor, 'get_exports_id_status', x.report)
    const { report: _r, ...out } = x
    return out
  }
}
