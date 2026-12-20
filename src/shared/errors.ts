/** Refusal with the status and code clients see. Kinds replace raw statuses when modules are restructured. */
export class Denied extends Error {
  constructor(
    readonly status: 401 | 403 | 404 | 409 | 412 | 422 | 429 | 503,
    readonly code: string,
    readonly message: string,
  ) {
    super(message)
  }
}
/** Malformed input that fails validation before any work happens. */
export class InvalidInput extends Error {}
/** The request has no live session. */
export class Unauthenticated extends Error {}

export type ErrorKind =
  | 'not_found'
  | 'conflict'
  | 'stale'
  | 'invalid'
  | 'forbidden'
  | 'unauthenticated'
  | 'limited'
  | 'unavailable'
/** Status each kind maps to. Services throw kinds, never statuses. */
export const KIND_STATUS: Record<ErrorKind, 401 | 403 | 404 | 409 | 412 | 422 | 429 | 503> = {
  unauthenticated: 401,
  limited: 429,
  unavailable: 503,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  stale: 412,
  invalid: 422,
}
/** Base of the typed refusals a restructured module throws. The code is stable and seen by clients. */
export class DomainError extends Error {
  constructor(
    readonly kind: ErrorKind,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}
/** The caller's roles do not grant the operation. */
export class RoleDenied extends DomainError {
  constructor() {
    super('forbidden', 'ROLE_DENIED', 'You are not allowed to do this')
  }
}
