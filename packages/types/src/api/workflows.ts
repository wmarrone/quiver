import type {
  WorkflowDeliveryApp,
  WorkflowDeliveryMethod,
  WorkflowVerificationPolicy,
} from '../workflows.js'

export type WorkflowDefinitionSummary = {
  slug: string
  version: number
  title: string
  isPhi: boolean
  /** False for render-only definitions that cannot be assigned or sent via guest links or kiosk. */
  isAssignable?: boolean
}

export type CreateWorkflowAssignmentRequest = {
  recipientName: string
  recipientEmail?: string | null
  recipientPhone?: string | null
  subjectPatientId?: number | null
  /** CDR patient slug; resolved to `subjectPatientId` server-side. Required for knowledge policies. */
  subjectPatientSlug?: string | null
  deliveryApp?: WorkflowDeliveryApp
  deliveryMethod?: WorkflowDeliveryMethod
  verificationPolicy?: WorkflowVerificationPolicy
  expiresAt?: string
  items: Array<{
    definitionSlug: string
    definitionVersion?: number
    sequence?: number
    isRequired?: boolean
  }>
}

export type WorkflowAssignmentItemSummary = {
  id: number
  sequence: number
  isRequired: boolean
  status: string
  definitionSlug: string
  definitionVersion: number
  title: string
  isPhi: boolean
  submittedAt: string | null
}

export type WorkflowGrantSummary = {
  id: number
  grantType: string
  expiresAt: string
  useCount: number
  maxUses: number
}

export type WorkflowAssignmentDetail = {
  slug: string
  recipientName: string
  recipientEmail: string | null
  recipientPhone: string | null
  subjectPatientId: number | null
  subjectPatientSlug: string | null
  deliveryApp: WorkflowDeliveryApp
  deliveryMethod: WorkflowDeliveryMethod
  verificationPolicy: WorkflowVerificationPolicy
  verificationRequired: boolean
  status: string
  expiresAt: string
  completedAt: string | null
  createdInOrgId: number
  ownerOrgId: number
  items: WorkflowAssignmentItemSummary[]
  /** Active (non-revoked) grants for revoke / handoff management. */
  grants: WorkflowGrantSummary[]
}

export type IssueGrantRequest = {
  reissue?: boolean
  sendEmail?: boolean
}

export type IssueGrantResponse = {
  grantId: number
  expiresAt: string
  devLinkUrl?: string
}

export type AddAssignmentItemRequest = {
  definitionSlug: string
  definitionVersion?: number
  sequence?: number
  isRequired?: boolean
  prerequisiteItemId?: number | null
}

export type RemindResponse = {
  sent: boolean
}

export type CompleteAssignmentResponse = {
  slug: string
  status: string
  completedAt: string
}

export type KioskGrantResponse = {
  grantId: number
  expiresAt: string
  handoffUrl: string
}

export type WorkflowAssignmentItemResponse = {
  itemId: number
  status: string
  isPhi: boolean
  answers: Record<string, unknown>
  submittedAt: string | null
}
