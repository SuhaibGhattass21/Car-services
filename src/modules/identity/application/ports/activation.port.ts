export type Activated = 'activated' | 'invalid' | 'replay'
export interface ActivationPort {
  activate(i: {
    invitation: string
    passwordHash: string
    enrollment: string
    enrollmentExpires: Date
    challenge: { id: string; digest: string; expires: Date }
    deliver: (phone: string) => Promise<void>
    key: string
    correlation: string
  }): Promise<Activated>
}
