export const TEMPLATE_KINDS = ['intake', 'condition', 'diagnosis', 'qc', 'workflow'] as const
export const TEMPLATE_STATES = ['draft', 'published', 'retired'] as const
export type TemplateKind = (typeof TEMPLATE_KINDS)[number]
export type TemplateState = (typeof TEMPLATE_STATES)[number]
