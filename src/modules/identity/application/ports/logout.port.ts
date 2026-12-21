export type Receipt = { id: string; version: number; state: 'revoked'; correlation: string }
export type RevokeResult =
  { status: 'revoked'; version: number } | { status: 'replay' } | { status: 'gone' }
export interface RevocationPort {
  revoke(i: {
    session: string
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<RevokeResult>
}
