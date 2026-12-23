import type { ReleaseFacts } from '../../domain/rules/release-check.rules'
import type { Reach } from './qc.port'

export interface ReleaseCheckPort {
  /** `null` means the custody is not found or not reachable. */
  facts(id: string, self: string, r: Reach): Promise<ReleaseFacts | null>
}
