/** Reserved `audit_log.action` values for Value Creation Plan mutations. */

export const VCP_AUDIT_ACTIONS = {
  PLAN_STATUS_CHANGED: 'VCP_PLAN_STATUS_CHANGED',
  PLAN_REVISION_PUBLISHED: 'VCP_PLAN_REVISION_PUBLISHED',
  PLAN_REHYDRATED: 'VCP_PLAN_REHYDRATED',
} as const

export const VCP_AUDIT_RESOURCE_TYPES = {
  plan: 'vcp_plan',
} as const
