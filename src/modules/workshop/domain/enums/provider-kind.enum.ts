export const PROVIDER_KINDS = ['workshop', 'supplier', 'tow'] as const
export type ProviderKind = (typeof PROVIDER_KINDS)[number]
