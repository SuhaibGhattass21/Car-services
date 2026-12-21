import type { Actor } from '../../../../shared/actor'
import { Me, SessionProfilePort } from '../ports/read-me.port'
export class ReadMe {
  constructor(private readonly store: SessionProfilePort) {}
  async execute(actor: Actor): Promise<Me | null> {
    return this.store.read(actor)
  }
}
