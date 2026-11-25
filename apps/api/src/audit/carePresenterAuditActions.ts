/**
 * Reserved `audit_log.action` values for Arrow Care presenter mode (QVR-213).
 * Rows carry numeric ids only. Never a name, date of birth, or screen content.
 */
export const CARE_PRESENTER_AUDIT_ACTIONS = {
  started: 'care_presenter_session.started',
  resumed: 'care_presenter_session.resumed',
  ended: 'care_presenter_session.ended',
  list: 'care_presenter_session.list',
} as const

export const CARE_PRESENTER_AUDIT_RESOURCE = 'care_presenter_session'
