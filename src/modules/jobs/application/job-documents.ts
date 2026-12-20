import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'

/** The ids of the documents a customer may open for a job. */
export type JobDocuments = {
  quotes: string[]
  invoices: string[]
  handovers: string[]
  assets: string[]
  surveys: string[]
  warranties: string[]
  disclosures: string[]
}
export interface JobDocumentStore {
  /** Null when the job is not this principal's. */
  documents(job: string, principal: string): Promise<JobDocuments | null>
}
/** What the owner of a job may open: released documents only, as ids. */
export class JobDocumentService {
  constructor(private readonly store: JobDocumentStore) {}
  async read(actor: Actor, job: string) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const docs = await this.store.documents(job, actor.principal)
    if (!docs) throw new Denied(404, 'NOT_FOUND', 'Job not found')
    return docs
  }
}
