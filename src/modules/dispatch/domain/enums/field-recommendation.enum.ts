export const FIELD_RECOMMENDATIONS = ['repair', 'tow', 'escalate'] as const
export type FieldRecommendation = (typeof FIELD_RECOMMENDATIONS)[number]
