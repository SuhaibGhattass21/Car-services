import { requireScope, type Authorizer } from '../../identity/application/authorize'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { auditListing, redact, type AuditEvent, type AuditFilters } from '../domain/audit-event'

export interface AuditEvents {
  list(p: Page & { limit: number }, f: AuditFilters): Promise<(AuditEvent & { mark: string })[]>
  find(id: string): Promise<AuditEvent | null>
}
const shown = (e: AuditEvent): AuditEvent => {
  const out = { ...e }
  if (out.before_data !== undefined) out.before_data = redact(out.before_data)
  if (out.after_data !== undefined) out.after_data = redact(out.after_data)
  return out
}
/** Read-only history of who did what. Super Admin only, with secrets and contact details hidden. */
export class AuditEventService {
  constructor(
    private readonly store: AuditEvents,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: Page, filters: AuditFilters) {
    await requireScope(this.auth, actor, 'get_audit_events', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...e }) => shown(e)),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(auditListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_audit_events_id', 'organization')
    const e = await this.store.find(id)
    if (!e) throw new Denied(404, 'NOT_FOUND', 'Audit event not found')
    return shown(e)
  }
}
