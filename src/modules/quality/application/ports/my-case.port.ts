import type { Page } from '../../../../shared/paging'
import type { MyCase } from '../../domain/rules/case.rules'

export interface MyCasePort {
  list(p: Page & { limit: number }, principal: string): Promise<(MyCase & { mark: string })[]>
}
