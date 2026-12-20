import type { DataSource } from 'typeorm'
import type { AuditEventPort } from '../../application/ports/audit-event.port'

const T = (c: string) => `to_char(e.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `e.id,e.version,e.actor,e.action,e.target_type,e.target,e.before_data,e.after_data,e.reason,e.correlation,
 ${T('created_at')} created_at,${T('updated_at')} updated_at,${T('occurred')} occurred`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['actor', 'before_data', 'after_data', 'reason']) if (r[k] === null) delete r[k]
  return r as never
}
export class AuditEventRepository implements AuditEventPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<AuditEventPort['list']>[0], f: Parameters<AuditEventPort['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from audit_event e
 where ($1::uuid IS NULL OR e.actor=$1)
 AND ($2::timestamptz IS NULL OR e.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (e.updated_at,e.id)>($3,$4::uuid))
 ORDER BY e.updated_at,e.id LIMIT $5`,
      [f.actor ?? null, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const row = (await this.db.query(`select ${COLS} from audit_event e where e.id=$1`, [id]))[0]
    return row ? shape(row) : null
  }
}
