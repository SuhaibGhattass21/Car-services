import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type Interaction,
  type InteractionFilters,
  type NewInteraction,
} from '../../domain/rules/interaction.rules'

/** Which interactions a staff member reaches: all, those of their department, or their own and related ones. */
export type InteractionReach = { all: boolean; department: boolean; assigned: boolean }
export type InteractionRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'no_staff'
  | 'invalid_reference'
  | 'mismatch'
  | 'out_of_reach'
  | 'future'
  | 'no_follow_up'
  | 'completed'
export type InteractionOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: InteractionRefusal }
export interface InteractionPort {
  list(
    p: Page & { limit: number },
    f: InteractionFilters,
    self: string,
    r: InteractionReach,
  ): Promise<(Interaction & { mark: string })[]>
  find(id: string, self: string, r: InteractionReach): Promise<Interaction | null>
  create(i: {
    value: NewInteraction
    id: string
    key: string
    requestHash: string
    actor: string
    reach: InteractionReach
    correlation: string
  }): Promise<InteractionOutcome>
  complete(i: {
    id: string
    outcome: string
    version: number
    key: string
    requestHash: string
    actor: string
    reach: InteractionReach
    correlation: string
  }): Promise<InteractionOutcome>
}
