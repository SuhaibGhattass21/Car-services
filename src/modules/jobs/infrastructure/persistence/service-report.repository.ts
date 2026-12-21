import type { DataSource } from 'typeorm'
import type { ServiceReportRead, ServiceReportPort } from '../../application/ports/service-report.port'
import { JobDocumentRepository } from './job-document.repository'

export class ServiceReportRepository implements ServiceReportPort {
  private readonly docs: JobDocumentRepository
  constructor(private readonly db: DataSource) {
    this.docs = new JobDocumentRepository(db)
  }
  async report(job: string, principal: string): Promise<ServiceReportRead> {
    const j = (
      await this.db.query(
        `select j.id,j.ref,j.state,j.closed_at from job j
 where j.id=$1 AND j.owner=(select c.id from customer c join principal p on p.id=c.actor where p.id=$2 AND p.state='active')`,
        [job, principal],
      )
    )[0]
    if (!j) return 'not_found'
    if (!['released', 'closed'].includes(j.state)) return 'not_released'
    // Completed work whose newest quality check passed, with the technician's newest log.
    // Only descriptions, tests, parts and customer-visible files leave: no costs, notes or workshops.
    const rows = await this.db.query(
      `select w.id work,i.service,r.performed description,r.tests,
 coalesce((select array_agg(distinct c.description order by c.description) from consumption c where c.work=w.id),'{}') parts,
 coalesce((select array_agg(distinct a.id order by a.id) from attachment x join asset a on a.id=x.asset
   where x.target_type='work_order' AND x.target=w.id AND x.visibility='customer' AND a.state='clean'),'{}') evidence
 from work_order w join request_item i on i.id=w.item
 join lateral (select performed,tests from repair_log where work=w.id order by completed desc,id desc limit 1) r on true
 where w.job=$1 AND w.state='completed' AND exists(
  select 1 from (select result,critical from qc_report where work=w.id order by created_at desc,id desc limit 1) q
  where q.result IN ('pass','conditional') AND NOT q.critical)
 order by w.created_at,w.id`,
      [j.id],
    )
    const d = await this.docs.documents(j.id, principal)
    const documents = d ? [...new Set(Object.values(d).flat())].sort() : []
    return {
      id: j.id,
      ref: j.ref,
      ...(j.closed_at ? { closed_at: new Date(j.closed_at).toISOString() } : {}),
      completed_services: rows.map((r: Record<string, unknown>) => ({
        work: r.work as string,
        service: r.service as string,
        description: r.description as string,
        tests: r.tests as string,
        parts: r.parts as string[],
        evidence: r.evidence as string[],
      })),
      documents,
    }
  }
}
