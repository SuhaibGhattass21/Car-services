import type { Receipt } from '../../../../shared/receipt'
import type {
  NewFeedback,
  WorkAssignment,
  WorkTransition,
} from '../../domain/rules/work-order-action.rules'
import type { WorkshopReach } from './diagnosis-read.port'

export type WorkActionDone = { outcome: 'done' | 'replay'; receipt: Receipt }
export type WorkActionCommon = {
  principal: string
  reach: WorkshopReach
  id: string
  version: number
  key: string
  requestHash: string
  correlation: string
}
export interface WorkOrderActionPort {
  assign(i: WorkActionCommon & { value: WorkAssignment }): Promise<WorkActionDone | { outcome: string }>
  feedback(i: WorkActionCommon & { value: NewFeedback }): Promise<WorkActionDone | { outcome: string }>
  transition(
    i: WorkActionCommon & { value: WorkTransition; broad: boolean },
  ): Promise<WorkActionDone | { outcome: string }>
}
