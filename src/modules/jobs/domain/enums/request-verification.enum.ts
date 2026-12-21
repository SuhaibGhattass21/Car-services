export const REQUEST_VERIFICATIONS = ['otp', 'manual', 'pending'] as const
export type RequestVerification = (typeof REQUEST_VERIFICATIONS)[number]
