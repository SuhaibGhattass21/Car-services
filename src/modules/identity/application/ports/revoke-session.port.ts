export type SessionRevoked =
  | { status: 'revoked'; version: number; related: string[] }
  | { status: 'not_found' }
  | { status: 'stale' }
  | { status: 'replay' }
export interface SessionRevocationPort {
  revoke(i: {
    principal: string
    target: string
    version: number
    key: string
    requestHash: string
    correlation: string
  }): Promise<SessionRevoked>
}
