export const LEG_MODES = ['drive', 'tow', 'transporter'] as const
export type LegMode = (typeof LEG_MODES)[number]
