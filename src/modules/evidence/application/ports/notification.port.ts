import type { Page } from '../../../../shared/paging'
import type { MyNotification } from '../../domain/rules/notification.rules'

export interface NotificationPort {
  /** The registered customer's own messages, oldest change first. */
  listMine(
    principal: string,
    p: Page & { limit: number },
  ): Promise<(MyNotification & { mark: string })[]>
}
