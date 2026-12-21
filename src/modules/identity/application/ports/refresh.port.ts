export type Rotated = 'rotated' | 'replay' | 'gone'
export interface RotationPort {
  rotate(i: {
    session: string
    principal: string
    key: string
    requestHash: string
    hash: string
    expires: Date
    correlation: string
  }): Promise<Rotated>
}
