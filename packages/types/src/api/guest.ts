import type {
  WorkflowItemStatus,
  WorkflowVerificationPolicy,
  WorkflowDefinitionSchema,
} from '../workflows.js'
import type { StoredScore } from '../schemas/questionnaires.js'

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
  /** Null until verified when the assignment requires step-up verification. */
  recipientName: string | null
  status: string
  expiresAt: string
  completedAt: string | null
  verified: boolean
  verificationPolicy: WorkflowVerificationPolicy
  kiosk: boolean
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
  kiosk?: boolean
  scores?: StoredScore[]
  consent?: Record<
    string,
    {
      title: string
      summary: string
      body: string
      versionNumber: number
      contentHash: string
    }
  >
  signaturePresentations?: Record<
    string,
    Record<
      string,
      { title: string; summary: string; body: string; versionNumber: number; contentHash: string }
    >
  >
}

export type GuestSaveResponseRequest = {
  answers: Record<string, unknown>
  consentSeen?: Record<string, { version: number; contentHash: string }>
  signatureSeen?: Record<string, { version: number; contentHash: string }>
}

export type GuestSubmitItemResponse = {
  submitted: boolean
  packetComplete: boolean
  scores: StoredScore[]
  consentCopy?: string
}
