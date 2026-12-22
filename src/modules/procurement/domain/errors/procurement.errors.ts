import { DomainError, type ErrorKind } from '../../../../shared/errors'

type Table = Record<string, [ErrorKind, string, string]>
export const refusalOf = (table: Table, outcome: string) => new DomainError(...table[outcome])

export const PURCHASE_REFUSALS: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Purchase not found'],
  job_not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  stale: ['stale', 'STALE_VERSION', 'The purchase changed since you read it'],
  invalid_department: [
    'invalid',
    'INVALID_DEPARTMENT',
    'The department must exist and be within your reach',
  ],
  invalid_provider: ['invalid', 'INVALID_PROVIDER', 'The provider must be an active supplier'],
  job_not_open: ['conflict', 'JOB_NOT_OPEN', 'The job is not open'],
  invalid_line: [
    'invalid',
    'INVALID_LINE',
    'A job purchase line must rest on a line of an accepted quotation of the same job',
  ],
  not_actionable: [
    'conflict',
    'PURCHASE_NOT_ACTIONABLE',
    'The purchase is not in a state that allows this',
  ],
  cost_overrun: ['conflict', 'COST_OVERRUN', 'A line costs more than the approved quote line'],
  qty_overrun: ['conflict', 'QTY_OVERRUN', 'The quantities ordered exceed the approved quote line'],
  quote_not_accepted: ['conflict', 'QUOTE_NOT_ACCEPTED', 'The quotation behind a line is not accepted'],
  deposit_unpaid: [
    'conflict',
    'DEPOSIT_NOT_PAID',
    'The deposit of the quotation is not covered by verified payments',
  ],
  lines_removed: [
    'invalid',
    'LINES_REMOVED',
    'A revision keeps every existing line. Cancel the purchase to drop lines',
  ],
  reason_required: [
    'invalid',
    'REASON_REQUIRED',
    'Closing before everything is received needs a reason',
  ],
}

export class ConsumptionNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Consumption not found')
  }
}
export const CREATE_CONSUMPTION_REFUSALS: Table = {
  conflict: PURCHASE_REFUSALS.conflict,
  not_found: ['not_found', 'NOT_FOUND', 'Work order not found'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can record consumption'],
  work_closed: ['conflict', 'WORK_CLOSED', 'The work order is cancelled'],
  invalid_movement: [
    'invalid',
    'INVALID_MOVEMENT',
    'The movement must be an issue of stock to this work order',
  ],
  movement_exceeded: [
    'conflict',
    'MOVEMENT_EXCEEDED',
    'The consumption would exceed the quantity issued by the movement',
  ],
}

export class MovementNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Movement not found')
  }
}

export class PartRequestNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Part request not found')
  }
}
export const CREATE_PART_REFUSALS: Table = {
  conflict: PURCHASE_REFUSALS.conflict,
  not_found: ['not_found', 'NOT_FOUND', 'Work order not found'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can request parts'],
  work_closed: ['conflict', 'WORK_CLOSED', 'The work order is completed or cancelled'],
  invalid_needed: ['invalid', 'INVALID_NEEDED', 'The needed-by date must be in the future'],
}
export const PART_ACTION_REFUSALS: Table = {
  conflict: PURCHASE_REFUSALS.conflict,
  not_found: ['not_found', 'NOT_FOUND', 'Part request not found'],
  stale: ['stale', 'STALE_VERSION', 'The part request changed since you read it'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can do this'],
  not_actionable: [
    'conflict',
    'PART_NOT_ACTIONABLE',
    'The part request is not in a state that allows this',
  ],
  invalid_offer: [
    'invalid',
    'INVALID_OFFER',
    'The offer must be a current supplier offer for this part that covers the quantity',
  ],
}

export class PurchaseLineNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Purchase line not found')
  }
}
export const MOVEMENT_REFUSALS: Table = {
  conflict: PURCHASE_REFUSALS.conflict,
  not_found: ['not_found', 'NOT_FOUND', 'Purchase line not found'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can post movements'],
  purchase_not_active: [
    'conflict',
    'PURCHASE_NOT_ACTIVE',
    'Movements are posted only against an ordered, partly or fully received purchase',
  ],
  exceeds_order: ['conflict', 'QTY_EXCEEDS_ORDER', 'Receipts would exceed the ordered quantity'],
  insufficient: [
    'conflict',
    'INSUFFICIENT_BALANCE',
    'The balance of the line does not cover this quantity',
  ],
  invalid_work: [
    'invalid',
    'INVALID_WORK',
    'A job issue must name the approved work order of this line. Internal purchases are not issued to work',
  ],
  work_closed: ['conflict', 'WORK_CLOSED', 'The work order is completed or cancelled'],
  invalid_original: [
    'invalid',
    'INVALID_ORIGINAL',
    'A replacement answers a return and a reversal answers an issue, both on this line',
  ],
  exceeds_original: [
    'conflict',
    'QTY_EXCEEDS_ORIGINAL',
    'The quantity exceeds what the original movement leaves',
  ],
}

export class SupplierOfferNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Supplier offer not found')
  }
}
export const CREATE_OFFER_REFUSALS: Table = {
  conflict: PURCHASE_REFUSALS.conflict,
  not_found: ['not_found', 'NOT_FOUND', 'Part request not found'],
  part_closed: [
    'conflict',
    'PART_NOT_ACTIONABLE',
    'Offers are taken only for part requests that are not yet ordered, issued or cancelled',
  ],
  invalid_provider: ['invalid', 'INVALID_PROVIDER', 'The provider must be an active supplier'],
  invalid_validity: ['invalid', 'INVALID_VALIDITY', 'The offer must be valid until a future time'],
}
