import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type Attachment,
  type AttachmentFilters,
  type NewAttachment,
} from '../../domain/rules/attachment.rules'

/** A customer reaches files on their own requests. Staff reach them through organization scope or the tasks they hold or their department holds. */
export type AttachmentReach = {
  customer: boolean
  all: boolean
  department: boolean
  assigned: boolean
}
export type AttachmentOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_found' | 'bad_asset' | 'duplicate' }
export interface AttachmentPort {
  list(
    p: Page & { limit: number },
    f: AttachmentFilters,
    self: string,
    r: AttachmentReach,
  ): Promise<(Attachment & { mark: string })[]>
  find(id: string, self: string, r: AttachmentReach): Promise<Attachment | null>
  create(i: {
    value: NewAttachment
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    reach: AttachmentReach
    correlation: string
  }): Promise<AttachmentOutcome>
}
