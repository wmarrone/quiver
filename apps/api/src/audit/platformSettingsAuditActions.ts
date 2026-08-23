/**
 * Reserved `audit_log.action` values for platform settings mutations.
 * `resourceType` is `platform_setting`; `resourceId` is 0 (no numeric PK).
 */
export const PLATFORM_SETTINGS_AUDIT_ACTIONS = {
  updated: 'platform_setting.updated',
  cleared: 'platform_setting.cleared',
} as const
