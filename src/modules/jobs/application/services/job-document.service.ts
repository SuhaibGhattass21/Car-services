import { JobNotFound } from '../../domain/errors/jobs.errors'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { JobDocumentPort } from '../ports/job-document.port'
/** What the owner of a job may open: released documents only, as ids. */
export class JobDocumentService {
  constructor(private readonly store: JobDocumentPort) {}
  async read(actor: Actor, job: string) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const docs = await this.store.documents(job, actor.principal)
    if (!docs) throw new JobNotFound()
    return docs
  }
}
