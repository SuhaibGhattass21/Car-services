import type { LegKind } from '../enums/leg-kind.enum'
import type { LegMode } from '../enums/leg-mode.enum'
import type { LegState } from '../enums/leg-state.enum'

/** What the crew sees of a journey they are assigned to. */
export type FieldLeg = {
  id: string
  job: string
  kind: LegKind
  mode: LegMode
  origin: string
  destination: string
  planned: string
  state: LegState
}
export const fieldLegListing = 'field:legs'
