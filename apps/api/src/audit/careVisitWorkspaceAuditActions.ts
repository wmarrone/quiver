/**
 * Reserved `audit_log.action` values for the Arrow Care visit workspace (QVR-268).
 * Details carry slugs, section key, and version only — never section payload values or PHI.
 */
export const CARE_VISIT_WORKSPACE_AUDIT_ACTIONS = {
  read: 'care_visit_workspace.read',
  sectionUpdated: 'care_visit_workspace.section_updated',
} as const

export const CARE_VISIT_WORKSPACE_AUDIT_RESOURCE = 'care_visit_workspace'
