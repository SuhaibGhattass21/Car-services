import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { ExportOutcome, ExportPort } from '../../application/ports/export.port'

const stop = (outcome: string) => new Stop<ExportOutcome>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class ExportRepository implements ExportPort {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<ExportPort['create']>[0]) {
    const scope = 'post_exports'
    return stopping<ExportOutcome>(this.db, async (m) => {
      const me = (await m.query(`select id from staff where actor=$1 AND active`, [i.principal]))[0]
      if (!me) throw stop('not_staff')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      await m.query(
        `insert into export_job(id,staff,report,filters,format,state) values($1,$2,$3,$4::jsonb,$5,'queued')`,
        [i.id, me.id, i.value.report, JSON.stringify(i.value.filters), i.value.format],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values(gen_random_uuid(),$1,'export_request','export_job',$2,null,$3,$4,now())`,
        [
          i.principal,
          i.id,
          JSON.stringify({ report: i.value.report, format: i.value.format }),
          i.correlation,
        ],
      )
      const receipt: Receipt = { id: i.id, version: 1, state: 'queued', correlation: i.correlation }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  async status(id: string, principal: string) {
    const row = (
      await this.db.query(
        `select e.id,e.report,e.asset,${T('e.expires')} expires,
 case when e.state='ready' AND e.expires IS NOT NULL AND e.expires<=now() then 'expired' else e.state end state
 from export_job e join staff s on s.id=e.staff where e.id=$1 AND s.actor=$2`,
        [id, principal],
      )
    )[0]
    if (!row) return null
    for (const k of Object.keys(row)) if (row[k] === null) delete row[k]
    return row
  }
}
