import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { JobNotFound } from '../../domain/errors/quality.errors'
import type { CallbackWindowPort } from '../ports/callback-window.port'

/** The owner sees when the priority after-sales period of their job runs, apart from any warranty. */
export class CallbackWindowService {
  constructor(private readonly store: CallbackWindowPort) {}
  async read(actor: Actor, job: string) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const x = await this.store.find(job, actor.principal)
    if (!x) throw new JobNotFound()
    return x
  }
}
