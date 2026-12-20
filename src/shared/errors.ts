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
