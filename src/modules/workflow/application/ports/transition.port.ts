import { type Page } from '../../../../shared/paging'
import { type Transition, type TransitionFilters } from '../../domain/rules/transition.rules'

/** Whose changes the caller may see, by who made them: everyone, their department, themselves, or direct reports. */
export type TransitionReach = { all: boolean; department: boolean; own: boolean; related: boolean }
export interface TransitionPort {
  list(
    p: Page & { limit: number },
    f: TransitionFilters,
    self: string,
    r: TransitionReach,
  ): Promise<(Transition & { mark: string })[]>
  find(id: string, self: string, r: TransitionReach): Promise<Transition | null>
}
