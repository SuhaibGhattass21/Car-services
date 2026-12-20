import { type Page } from '../../../../shared/paging'
import { type AuditEvent, type AuditFilters } from '../../domain/rules/audit-event.rules'

export interface AuditEventPort {
  list(p: Page & { limit: number }, f: AuditFilters): Promise<(AuditEvent & { mark: string })[]>
  find(id: string): Promise<AuditEvent | null>
}
