/** Platform workflow definition lifecycle. */
export const WORKFLOW_DEFINITION_STATUSES = ['draft', 'published', 'retired'] as const
export type WorkflowDefinitionStatus = (typeof WORKFLOW_DEFINITION_STATUSES)[number]

/** Assignment (packet) lifecycle. */
export const WORKFLOW_ASSIGNMENT_STATUSES = [
  'draft',
  'issued',
  'claimed',
  'verified',
  'in_progress',
  'completed',
  'expired',
  'revoked',
] as const
export type WorkflowAssignmentStatus = (typeof WORKFLOW_ASSIGNMENT_STATUSES)[number]

/** Item within a packet. */
export const WORKFLOW_ITEM_STATUSES = ['pending', 'in_progress', 'submitted'] as const
export type WorkflowItemStatus = (typeof WORKFLOW_ITEM_STATUSES)[number]

/** Response draft/submit state. */
export const WORKFLOW_RESPONSE_STATUSES = ['in_progress', 'submitted'] as const
export type WorkflowResponseStatus = (typeof WORKFLOW_RESPONSE_STATUSES)[number]

export const WORKFLOW_GRANT_TYPES = ['magic_link', 'kiosk', 'staff_proxy'] as const
export type WorkflowGrantType = (typeof WORKFLOW_GRANT_TYPES)[number]

export const WORKFLOW_DELIVERY_METHODS = ['email', 'kiosk', 'link_only'] as const
export type WorkflowDeliveryMethod = (typeof WORKFLOW_DELIVERY_METHODS)[number]

/** Guest delivery app (Arrow Care vs Arrow Apex). */
export const WORKFLOW_DELIVERY_APPS = ['care', 'apex'] as const
export type WorkflowDeliveryApp = (typeof WORKFLOW_DELIVERY_APPS)[number]

export const WORKFLOW_VERIFICATION_POLICIES = [
  'none',
  'email_otp',
  'knowledge',
  'knowledge_and_otp',
] as const
export type WorkflowVerificationPolicy = (typeof WORKFLOW_VERIFICATION_POLICIES)[number]

export const GUEST_VERIFICATION_MODES = ['email_otp', 'knowledge'] as const
export type GuestVerificationMode = (typeof GUEST_VERIFICATION_MODES)[number]

import type { QuestionnaireSchema } from './schemas/questionnaires.js'

/** Questionnaire definition schema stored in workflow_definition.schema (FEAT-26). */
export type WorkflowDefinitionSchema = QuestionnaireSchema

export const STUB_WORKFLOW_DEFINITION_SLUGS = {
  consulting: 'stub-consulting',
  intake: 'stub-patient-intake',
} as const

/** FEAT-26 all-types test questionnaire slug. */
export { TEST_ALL_TYPES_QUESTIONNAIRE_SLUG } from './schemas/questionnaires.js'

/** Default assignment deadline: 14 days from issue. */
export const DEFAULT_ASSIGNMENT_DEADLINE_DAYS = 14

/** Guest session idle TTL (ms). */
export const DEFAULT_GUEST_SESSION_MAX_AGE_MS = 30 * 60 * 1000

/** Kiosk grant TTL (ms). */
export const DEFAULT_KIOSK_GRANT_TTL_MS = 4 * 60 * 60 * 1000

/** Kiosk idle timeout (ms). */
export const DEFAULT_KIOSK_IDLE_MS = 5 * 60 * 1000

/** Kiosk grants are single-claim so a completed or abandoned kiosk token cannot be reused. */
export const DEFAULT_KIOSK_GRANT_MAX_USES = 1

/** Magic-link abuse-bound claim cap. */
export const DEFAULT_MAGIC_LINK_MAX_USES = 50

/** Guest verification OTP TTL (ms). */
export const GUEST_VERIFICATION_OTP_TTL_MS = 15 * 60 * 1000
