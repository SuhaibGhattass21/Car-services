import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type {
  ExportClaim,
  ExportFailure,
  ExportFile,
  ExportJobPort,
} from '../../application/ports/export-job.port'

/** UPDATE ... RETURNING comes back as [rows, count] from this driver; plain selects come back as rows. */
const rowsOf = <T>(r: unknown): T[] =>
  Array.isArray(r) && Array.isArray(r[0]) ? (r[0] as T[]) : (r as T[])

export class ExportJobRepository implements ExportJobPort {
  /** `only` limits the worker to the exports of these staff members; a worker for everyone leaves it out. */
  constructor(
    private readonly db: DataSource,
    private readonly only?: string[],
  ) {}
  async claimNext() {
    const rows = rowsOf<ExportClaim & { filters: unknown }>(
      await this.db.query(
        `update export_job e set state='running',version=e.version+1,updated_at=now()
 where e.id=(select id from export_job where state='queued' AND ($1::uuid[] IS NULL OR staff=any($1::uuid[])) order by created_at,id limit 1 for update skip locked)
 returning e.id,e.version,e.report,e.format,e.filters,e.staff,(select actor from staff where id=e.staff) principal`,
        [this.only ?? null],
      ),
    )
    return rows[0] ? { ...rows[0], filters: (rows[0].filters ?? {}) as ExportClaim['filters'] } : null
  }
  async requesterActive(staff: string) {
    return (
      (
        await this.db.query(
          `select 1 from staff s join principal p on p.id=s.actor where s.id=$1 AND s.active AND p.state='active'`,
          [staff],
        )
      ).length > 0
    )
  }
  finish(claim: ExportClaim, file: ExportFile, ttlHours: number) {
    return this.db.transaction(async (m) => {
      const job = (
        await m.query(`select version,state from export_job where id=$1 for update`, [claim.id])
      )[0]
      // Only the worker that took this export, and only while it is still running.
      if (!job || job.state !== 'running' || job.version !== claim.version) return false
      const asset = randomUUID()
      // The server made these bytes itself and holds their checksum, so there is nothing to scan.
      await m.query(
        `insert into asset(id,owner,object_key,media_type,bytes,checksum,captured,state)
 values($1,$2,$3,$4,$5,$6,now(),'clean')`,
        [asset, claim.principal, file.key, file.media_type, file.bytes, file.checksum],
      )
      await m.query(
        `update export_job set state='ready',asset=$2,expires=now()+make_interval(hours=>$3),
 version=version+1,updated_at=now() where id=$1`,
        [claim.id, asset, ttlHours],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,NULL,'export_ready','export_job',$2,$3,$4,now())`,
        [randomUUID(), claim.id, JSON.stringify({ asset, bytes: file.bytes }), randomUUID()],
      )
      return true
    })
  }
  async fail(claim: ExportClaim, reason: ExportFailure) {
    await this.db.transaction(async (m) => {
      const rows = rowsOf<{ id: string }>(
        await m.query(
          `update export_job set state='failed',version=version+1,updated_at=now()
 where id=$1 AND state='running' AND version=$2 returning id`,
          [claim.id, claim.version],
        ),
      )
      if (!rows.length) return
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,NULL,'export_failed','export_job',$2,$3,$4,now())`,
        [randomUUID(), claim.id, JSON.stringify({ reason }), randomUUID()],
      )
    })
  }
  async requeueStale(minutes: number) {
    const rows = rowsOf<{ id: string }>(
      await this.db.query(
        `update export_job set state='queued',version=version+1,updated_at=now()
 where state='running' AND updated_at<now()-make_interval(mins=>$1)
 AND ($2::uuid[] IS NULL OR staff=any($2::uuid[])) returning id`,
        [minutes, this.only ?? null],
      ),
    )
    return rows.length
  }
  async expireDue() {
    return this.db.transaction(async (m) => {
      const rows = rowsOf<{ id: string; asset: string | null }>(
        await m.query(
          `update export_job set state='expired',version=version+1,updated_at=now()
 where state='ready' AND expires IS NOT NULL AND expires<=now()
 AND ($1::uuid[] IS NULL OR staff=any($1::uuid[])) returning id,asset`,
          [this.only ?? null],
        ),
      )
      const assets = rows.map((r) => r.asset).filter((a): a is string => !!a)
      if (assets.length)
        await m.query(
          `update asset set state='archived',version=version+1,updated_at=now() where id=any($1) AND state='clean'`,
          [assets],
        )
      return rows.length
    })
  }
}
