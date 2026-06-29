import type {
  WorkflowItemStatus,
  WorkflowVerificationPolicy,
  WorkflowDefinitionSchema,
} from '../workflows.js'

export type GuestClaimRequest = {
  token: string
}

export type GuestClaimResponse = {
  assignmentSlug: string
  verificationPolicy: WorkflowVerificationPolicy
  kiosk: boolean
}

export type GuestVerifyRequest = {
  emailOtpAttemptId?: string
  emailOtpCode?: string
  dateOfBirth?: string
  phoneLastFour?: string
}

export type GuestStartEmailOtpResponse = {
  attemptId: string
  /** Dev/test only when SES is unavailable. */
  devCode?: string
}

export type GuestPacketItemSummary = {
  id: number
  sequence: number
  isRequired: boolean
  status: WorkflowItemStatus
  title: string
  isPhi: boolean
  gated: boolean
  hasDraft: boolean
}

export type GuestPacketResponse = {
  assignmentSlug: string
  recipientName: string
  status: string
  expiresAt: string
  completedAt: string | null
  verified: boolean
  items: GuestPacketItemSummary[]
}

export type GuestItemDetailResponse = {
  itemId: number
  status: WorkflowItemStatus
  definition: {
    slug: string
    version: number
    title: string
    schema: WorkflowDefinitionSchema
    isPhi: boolean
  }
  answers: Record<string, unknown>
  responseStatus: string
}

export type GuestSaveResponseRequest = {
  answers: Record<string, unknown>
}
