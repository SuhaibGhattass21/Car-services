export const EXCEPTION_STATES = ['pending', 'approved', 'rejected', 'applied'] as const
export type ExceptionState = (typeof EXCEPTION_STATES)[number]
