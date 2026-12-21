export const SIGNATURE_CAPACITIES = ['customer', 'field', 'custodian', 'representative'] as const
export type SignatureCapacity = (typeof SIGNATURE_CAPACITIES)[number]
