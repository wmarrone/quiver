/**
 * Reserved `audit_log.action` strings for IWMS external credentials.
 * All values fit within `audit_log.action` (`varchar(50)`).
 */
export const EXTERNAL_CREDENTIAL_AUDIT_ACTIONS = {
  CREATED: 'EXTERNAL_CREDENTIAL_CREATED',
  UPDATED: 'EXTERNAL_CREDENTIAL_UPDATED',
  ROTATED: 'EXTERNAL_CREDENTIAL_ROTATED',
  REVEALED: 'EXTERNAL_CREDENTIAL_REVEALED',
  REVEAL_DENIED: 'EXTERNAL_CREDENTIAL_REVEAL_DENIED',
  DEACTIVATED: 'EXTERNAL_CREDENTIAL_DEACTIVATED',
} as const

export type ExternalCredentialRevealDirection = 'self' | 'down'

export type ExternalCredentialRevealDenyReason = 'owning_org'
