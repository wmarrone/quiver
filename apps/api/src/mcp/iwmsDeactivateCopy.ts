export const RECORD_STAYS = 'The record itself is deactivated, not destroyed, and stays in history.'
export const DEACTIVATED_NOT_DELETED = 'The record is deactivated, not deleted.'
export const TAG_ASSIGNMENTS_GONE = "a tag's location assignments are removed for good"
export const TAG_ASSIGNMENTS_NOT_RESTORED = "They don't come back if the tag is restored."
export const NO_AGENT_UNDO = "There's no undo through the agent; a person restores records."
export const DOCUMENT_FILE_KEPT =
  'Deactivating a document keeps the stored file. The audit action is DOCUMENT_DELETED.'

export const CONFIRMATION_NO_LONGER_MATCHES = 'The confirmation no longer matches this record.'
export const CONFIRMATION_REPREVIEW =
  'Run preview_iwms_deactivation again and re-confirm with the user. Never retry the same token.'
export const DEPENDENTS_STILL_REFERENCE = 'Active records still reference this one.'
export const DEPENDENTS_WEB_DELETE = 'The user can still Delete this record in the web app.'

export const CONFIRMATION_REFUSAL_BODY = {
  error: `${CONFIRMATION_NO_LONGER_MATCHES} ${CONFIRMATION_REPREVIEW}`,
} as const

export const DEPENDENTS_BLOCK_BODY = {
  error: `${DEPENDENTS_STILL_REFERENCE} ${DEPENDENTS_WEB_DELETE}`,
} as const

const SHARED = [
  RECORD_STAYS,
  DEACTIVATED_NOT_DELETED,
  TAG_ASSIGNMENTS_GONE,
  TAG_ASSIGNMENTS_NOT_RESTORED,
  DEPENDENTS_WEB_DELETE,
  NO_AGENT_UNDO,
  DOCUMENT_FILE_KEPT,
].join(' ')

export const PREVIEW_IWMS_DEACTIVATION_DESCRIPTION = [
  'Show the user what deactivating one home-organization IWMS record would do, including what is permanently removed, and get their go-ahead before deactivate_iwms_record.',
  SHARED,
  'A location tag result includes assignedLocationCount, even when it is 0.',
  'A vendor or contact result includes dependents, even when every count is 0.',
  'confirmToken is present only when the record is active and every dependent count is 0.',
  'There is no practiceSlug.',
].join(' ')

export const DEACTIVATE_IWMS_RECORD_DESCRIPTION = [
  'Deactivate one home-organization IWMS record the user just confirmed.',
  'Send the confirmToken from preview_iwms_deactivation. The token lasts 5 minutes and works once.',
  'A batch can deactivate one record.',
  SHARED,
  'After any confirmation refusal (missing, expired, reused, mismatched, drift, or invalid grant),',
  CONFIRMATION_REPREVIEW,
  'After a dependents block,',
  DEPENDENTS_WEB_DELETE,
  'There is no practiceSlug.',
].join(' ')
