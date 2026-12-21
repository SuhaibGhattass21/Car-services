export type FactorResult = 'activated' | 'invalid' | 'replay'
export interface FactorPort {
  bind(i: {
    enrollment: string
    key: string
    correlation: string
    matches: (challenge: string, stored: string) => boolean
  }): Promise<FactorResult>
}
