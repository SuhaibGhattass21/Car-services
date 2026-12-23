import { DomainError, type ErrorKind } from '../../../../shared/errors'

type Table = Record<string, [ErrorKind, string, string]>
export const refusalOf = (table: Table, outcome: string) => new DomainError(...table[outcome])
export class WorkOrderNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Work order not found')
  }
}
export const CREATE_QC_REFUSALS: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Work order not found'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can record an inspection'],
  work_not_reviewable: [
    'conflict',
    'WORK_NOT_REVIEWABLE',
    'Only work in progress or completed can be inspected',
  ],
  invalid_form: [
    'invalid',
    'INVALID_FORM',
    'The form must be a quality form filled in for this work order',
  ],
  form_in_use: ['conflict', 'FORM_IN_USE', 'Another inspection already uses this form'],
  not_independent: [
    'conflict',
    'NOT_INDEPENDENT',
    'The reviewer must not have diagnosed or repaired this work order',
  ],
  invalid_item: ['invalid', 'INVALID_ITEM', 'Every checked criterion must be a question of the form'],
  incomplete: [
    'invalid',
    'CHECKLIST_INCOMPLETE',
    'Every required or critical criterion must be checked',
  ],
  invalid_evidence: ['invalid', 'INVALID_EVIDENCE', 'Evidence must be your own clean, unused uploads'],
}
export class CustodyNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Custody not found')
  }
}
