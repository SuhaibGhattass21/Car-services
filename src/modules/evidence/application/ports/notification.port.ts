import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { MyNotification } from '../../domain/rules/notification.rules'

export type ReadOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface NotificationPort {
  /** The registered customer's own messages, oldest change first. */
  listMine(
    principal: string,
    p: Page & { limit: number },
  ): Promise<(MyNotification & { mark: string })[]>
  /** Marks one of the customer's own delivered messages as read; reading it again changes nothing. */
  markRead(i: {
    principal: string
    id: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<ReadOutcome>
}
