export const REPAIR_RESULTS = ['pass', 'fail', 'na'] as const
export type RepairResult = (typeof REPAIR_RESULTS)[number]
