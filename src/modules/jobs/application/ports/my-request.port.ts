import { type Page } from '../../../../shared/paging'

export type MyRequest = {
  id: string
  ref: string
  priority: string
  method: string
  state: string
  preferred_at?: string
}
export const MY_REQUESTS_LISTING = 'my-requests'
export interface MyRequestPort {
  list(p: Page & { limit: number }, principal: string): Promise<(MyRequest & { mark: string })[]>
}
