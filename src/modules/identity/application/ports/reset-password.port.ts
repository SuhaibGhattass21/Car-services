export type Reset =
  { status: 'reset'; principal: string; version: number } | { status: 'invalid' } | { status: 'replay' }
export interface ResetPort {
  reset(i: {
    recovery: string
    passwordHash: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<Reset>
}
