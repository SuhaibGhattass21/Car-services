import type { FleetPoint } from '../../domain/rules/fleet-map.rules'
import type { HandoverWho } from './handover-read.port'

export interface JobLocationPort {
  /** The last known position of the job's own vehicle, or null when the job is not reachable. */
  locate(
    job: string,
    self: string,
    w: HandoverWho,
    staleAfterSeconds: number,
  ): Promise<FleetPoint | null>
}
