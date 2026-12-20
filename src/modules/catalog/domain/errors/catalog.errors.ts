import { DomainError, type ErrorKind } from '../../../../shared/errors'

export const BUNDLE_ITEM_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  unknown_bundle: ['invalid', 'UNKNOWN_BUNDLE', 'The bundle does not exist or is inactive'],
  unknown_service: ['invalid', 'UNKNOWN_SERVICE', 'The service does not exist or is inactive'],
  duplicate: ['conflict', 'DUPLICATE_BUNDLE_ITEM', 'That service is already in the bundle'],
}
/** Typed refusal for a store outcome. */
export const bundleItemRefusal = (outcome: string) => new DomainError(...BUNDLE_ITEM_REFUSALS[outcome])

export const ELIGIBILITY_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  unknown_service: ['invalid', 'UNKNOWN_SERVICE', 'The service does not exist'],
  unknown_make: ['invalid', 'UNKNOWN_MAKE', 'The make does not exist or is inactive'],
  unknown_model: ['invalid', 'UNKNOWN_MODEL', 'The model does not exist or is inactive'],
  model_of_other_make: ['invalid', 'MODEL_NOT_OF_MAKE', 'The model does not belong to that make'],
  overlap: [
    'conflict',
    'OVERLAPPING_ELIGIBILITY',
    'That service already covers this vehicle in an overlapping year range',
  ],
}
/** Typed refusal for a store outcome. */
export const eligibilityRefusal = (outcome: string) => new DomainError(...ELIGIBILITY_REFUSALS[outcome])

export const FORM_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  stale: ['stale', 'STALE_VERSION', 'The form changed since you read it'],
  not_found: ['not_found', 'NOT_FOUND', 'Not found'],
  unknown_template: [
    'invalid',
    'UNKNOWN_TEMPLATE',
    'The form template does not exist or is not published',
  ],
  restricted: ['forbidden', 'FORM_RESTRICTED', 'You may not submit this form'],
  context_required: [
    'invalid',
    'CONTEXT_REQUIRED',
    'This form must be tied to a request, work order or handover',
  ],
  context_mismatch: [
    'invalid',
    'CONTEXT_MISMATCH',
    'The request, work order and handover do not belong together',
  ],
  template_mismatch: [
    'invalid',
    'TEMPLATE_MISMATCH',
    'This template is not the one pinned for that service',
  ],
  future_capture: ['invalid', 'CAPTURED_IN_FUTURE', 'The capture time is in the future'],
  invalid_answers: ['invalid', 'INVALID_ANSWERS', 'The answers do not fit the form'],
  already_linked: ['conflict', 'ALREADY_LINKED', 'The form is already linked elsewhere'],
}
/** Typed refusal for a store outcome. */
export const formRefusal = (outcome: string) => new DomainError(...FORM_REFUSALS[outcome])

export const LOOKUP_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  unknown_parent: ['invalid', 'UNKNOWN_PARENT', 'The parent does not exist'],
  wrong_parent: ['invalid', 'INVALID_PARENT', 'The parent is not of a suitable family'],
  duplicate: ['conflict', 'DUPLICATE_LOOKUP', 'That code already exists in the family'],
}
/** Typed refusal for a store outcome. */
export const lookupRefusal = (outcome: string) => new DomainError(...LOOKUP_REFUSALS[outcome])

export const POLICY_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Policy not found'],
  stale: ['stale', 'STALE_VERSION', 'The policy changed since you read it'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The policy is not in a state that allows this'],
  duplicate: ['conflict', 'DUPLICATE_POLICY', 'That family, scope and revision already exists'],
  no_definition: [
    'invalid',
    'NO_FAMILY_DEFINITION',
    'Only price policies can be approved until a reviewed definition exists for other families',
  ],
}
/** Typed refusal for a store outcome. */
export const policyRefusal = (outcome: string) => new DomainError(...POLICY_REFUSALS[outcome])

export const QUESTION_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  unknown_template: ['invalid', 'UNKNOWN_TEMPLATE', 'The template does not exist'],
  wrong_kind: ['invalid', 'TEMPLATE_HAS_NO_QUESTIONS', 'Workflow templates have no questions'],
  not_draft: ['invalid', 'TEMPLATE_NOT_DRAFT', 'Only a draft template can take new questions'],
  duplicate_code: ['conflict', 'DUPLICATE_QUESTION', 'That code already exists in the template'],
  duplicate_position: [
    'conflict',
    'DUPLICATE_POSITION',
    'That position is already taken in the template',
  ],
  bad_condition: [
    'invalid',
    'INVALID_CONDITION',
    'The condition must refer to an earlier question it fits',
  ],
}
/** Typed refusal for a store outcome. */
export const questionRefusal = (outcome: string) => new DomainError(...QUESTION_REFUSALS[outcome])

const bad = (what: string): ['invalid', string, string] => [
  'invalid',
  'INVALID_' + what.toUpperCase(),
  `The ${what} does not exist, has the wrong kind or is retired`,
]
export const SERVICE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Service not found'],
  stale: ['stale', 'STALE_VERSION', 'The service changed since you read it'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The service is not in a state that allows this'],
  duplicate: ['conflict', 'DUPLICATE_SERVICE', 'That code and revision already exists'],
  bad_category: bad('category'),
  bad_workflow: bad('workflow'),
  bad_intake: bad('intake'),
  bad_diagnosis: bad('diagnosis'),
  bad_qc: bad('qc'),
  bad_pricing: bad('pricing'),
}
/** Typed refusal for a store outcome. */
export const serviceRefusal = (outcome: string) => new DomainError(...SERVICE_REFUSALS[outcome])

export const TEMPLATE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Template not found'],
  stale: ['stale', 'STALE_VERSION', 'The template changed since you read it'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The template is not in a state that allows this'],
  duplicate: ['conflict', 'DUPLICATE_TEMPLATE', 'That kind, code and revision already exists'],
  bad_condition_form: [
    'invalid',
    'INVALID_CONDITION_FORM',
    'The condition form must be a condition template that is not retired',
  ],
  bad_department: [
    'invalid',
    'INVALID_DEPARTMENT',
    'A step names a department that does not exist or is inactive',
  ],
}
/** Typed refusal for a store outcome. */
export const templateRefusal = (outcome: string) => new DomainError(...TEMPLATE_REFUSALS[outcome])

export class AnswerNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Answer not found')
  }
}

export class BundleItemNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Bundle item not found')
  }
}

export class EligibilityNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Eligibility not found')
  }
}

export class RequestNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Request not found')
  }
}

export class LookupNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'LookupRecord not found')
  }
}

export class ServiceNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Service not found')
  }
}

export class PolicyNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Policy not found')
  }
}

export class QuestionNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Question not found')
  }
}

export class SubmissionNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Submission not found')
  }
}

export class TemplateNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Template not found')
  }
}
