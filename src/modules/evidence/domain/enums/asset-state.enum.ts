export const ASSET_STATES = ['pending', 'quarantined', 'clean', 'rejected', 'archived'] as const
export type AssetState = (typeof ASSET_STATES)[number]
