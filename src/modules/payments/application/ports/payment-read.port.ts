import type { Page } from '../../../../shared/paging'
import type { Payment, PaymentFilters, PaymentStatus } from '../../domain/rules/payment.rules'

/** Which payments a staff member reaches: all, or those on requests their department, they or their jobs hold. */
export type PaymentReach = { all: boolean; department: boolean; assigned: boolean }
export interface PaymentReadPort {
  list(
    p: Page & { limit: number },
    f: PaymentFilters,
    self: string,
    r: PaymentReach,
  ): Promise<(Payment & { mark: string })[]>
  find(id: string, self: string, r: PaymentReach): Promise<Payment | null>
  /** The customer's own payment only. */
  status(id: string, principal: string): Promise<PaymentStatus | null>
}
