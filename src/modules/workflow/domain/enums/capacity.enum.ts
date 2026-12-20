export const CAPACITIES = [
  'manager',
  'acting',
  'super',
  'technical',
  'finance',
  'operations',
  'qc',
] as const
export type Capacity = (typeof CAPACITIES)[number]
