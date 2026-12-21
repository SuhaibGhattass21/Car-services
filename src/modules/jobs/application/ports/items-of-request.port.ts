import type { Page } from '../../../../shared/paging'
import type { RequestReach } from './request.port'

export type RequestItemView = { id: string; request: string; service: string; form?: string }
/** Who is asking: staff by reach, or a customer who owns the request or holds a current authorization for it. */
export type ItemsViewer = { staff: RequestReach } | { customer: true }
export interface ItemsOfRequestPort {
  /** null when the request is absent or the caller may not see it. */
  list(
    request: string,
    p: Page & { limit: number },
    principal: string,
    who: ItemsViewer,
  ): Promise<(RequestItemView & { mark: string })[] | null>
}
