import type { Receipt } from '../../../../shared/receipt'
import type { NewMilestone } from '../../domain/rules/milestone.rules'

export type MilestoneOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface MilestonePort {
  publish(i: {
    principal: string
    reach: { all: boolean; department: boolean; assigned: boolean }
    key: string
    requestHash: string
    correlation: string
    id: string
    job: string
    value: NewMilestone
  }): Promise<MilestoneOutcome>
}
