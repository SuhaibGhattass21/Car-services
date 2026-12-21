export const INVITATION_PURPOSES = ['activation', 'recovery'] as const
export type InvitationPurpose = (typeof INVITATION_PURPOSES)[number]
