import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { DeviceView } from '../../domain/rules/device.rules'

export type DeviceOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
type Common = { principal: string; key: string; requestHash: string; correlation: string }
export interface DevicePort {
  /** The caller's own active devices; the token is never returned. */
  list(p: Page & { limit: number }, principal: string): Promise<(DeviceView & { mark: string })[]>
  register(
    i: Common & { id: string; session: string; platform: string; cipher: string; token: string },
  ): Promise<DeviceOutcome>
  unregister(i: Common & { id: string }): Promise<DeviceOutcome>
}
