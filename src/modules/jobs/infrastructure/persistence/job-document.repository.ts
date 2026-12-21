import type { DataSource } from 'typeorm'
import type { JobDocumentPort, JobDocuments } from '../../application/ports/job-document.port'

/** Proposed. A cap on each list, so one job cannot return an unbounded answer. */
const CAP = 500
export class JobDocumentRepository implements JobDocumentPort {
  constructor(private readonly db: DataSource) {}
  async documents(job: string, principal: string): Promise<JobDocuments | null> {
    const j = (
      await this.db.query(
        `select j.id,j.request,j.state from job j
 where j.id=$1 AND j.owner=(select c.id from customer c join principal p on p.id=c.actor where p.id=$2 AND p.state='active')`,
        [job, principal],
      )
    )[0]
    if (!j) return null
    // Warranties and feedback belong to work that has been released.
    const done = ['released', 'closed'].includes(j.state)
    const ids = async (sql: string, args: unknown[] = [job]) =>
      (await this.db.query(`${sql} order by 1 limit ${CAP}`, args)).map((r: { id: string }) => r.id)
    return {
      // Drafts and internal reviews are not shown.
      quotes: await ids(
        `select id from quotation where job=$1 AND state IN ('published','accepted','declined','expired','invalidated')`,
      ),
      invoices: await ids(
        `select id from invoice where job=$1 AND state IN ('issued','superseded','settled')`,
      ),
      handovers: await ids(`select id from handover where job=$1 AND state IN ('verified','returned')`),
      // Files shared with the customer on this job, its request, its work orders or its handovers.
      assets: await ids(
        `select distinct a.id from attachment x join asset a on a.id=x.asset
 where x.visibility='customer' AND a.state='clean' AND (
  (x.target_type='job' AND x.target=$1) OR (x.target_type='request' AND x.target=$2)
  OR (x.target_type='work_order' AND x.target IN (select id from work_order where job=$1))
  OR (x.target_type='handover' AND x.target IN (select id from handover where job=$1 AND state IN ('verified','returned'))))`,
        [job, j.request],
      ),
      surveys: done ? await ids(`select id from survey where job=$1`) : [],
      warranties: done
        ? await ids(
            `select w.id from warranty w join quote_line l on l.id=w.line join quotation q on q.id=l.quote
 where q.job=$1 AND q.state='accepted'`,
          )
        : [],
      disclosures: await ids(
        `select e.id from release_exception e join qc_report r on r.id=e.report join work_order w on w.id=r.work
 where w.job=$1 AND e.owner=(select c.id from customer c join principal p on p.id=c.actor where p.id=$2)`,
        [job, principal],
      ),
    }
  }
}
