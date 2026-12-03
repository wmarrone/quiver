import type { WorkflowDefinitionStatus } from '../workflows.js'
import type {
  QuestionnaireAnswers,
  QuestionnaireSchema,
  ScoringProvenance,
  StoredScore,
} from '../schemas/questionnaires.js'

export type QuestionnaireCatalogEntry = {
  slug: string
  version: number
  title: string
  status: WorkflowDefinitionStatus
  isPhi: boolean
  /** False for render-only definitions that cannot be assigned or sent via guest links or kiosk. */
  isAssignable?: boolean
  ownerOrgId: number | null
  metadata?: QuestionnaireSchema['metadata']
  createdAt: string
  updatedAt: string
  deactivatedAt: string | null
}

export type QuestionnaireDetail = QuestionnaireCatalogEntry & {
  schema: QuestionnaireSchema
  consent?: Record<
    string,
    { title: string; summary: string; body: string; versionNumber: number; contentHash: string }
  >
  signature?: Record<
    string,
    Record<
      string,
      { title: string; summary: string; body: string; versionNumber: number; contentHash: string }
    >
  >
}

export type QuestionnaireListResponse = {
  items: QuestionnaireCatalogEntry[]
}

export type CreateQuestionnaireDraftRequest = {
  slug: string
  title: string
  schema: QuestionnaireSchema
  isPhi?: boolean
}

export type PublishQuestionnaireRequest = {
  /** When omitted, publishes the latest draft for the slug. */
  version?: number
}

export type DeprecateQuestionnaireRequest = {
  version: number
}

export type QuestionnaireResponseSummary = {
  id: number
  definitionSlug: string
  definitionVersion: number
  definitionTitle: string
  status: 'in_progress' | 'submitted'
  isTest: boolean
  submittedAt: string | null
  createdAt: string
  updatedAt: string
}

export type QuestionnaireResponseDetail = QuestionnaireResponseSummary & {
  answers: QuestionnaireAnswers
  scores: StoredScore[] | null
  scoringProvenance: ScoringProvenance[] | null
  assignmentSlug?: string | null
  itemId?: number
  consentDecisions?: Array<{
    questionId: string
    withdrawable: boolean
    withdrawnAt: string | null
  }>
  signature?: {
    attestations: Array<{
      slug: string
      questionId: string
      typedName: string
      nameEdited: boolean
      isProxy: boolean
      relationship: string | null
      authority: string | null
      authorityDescription: string | null
      attestedAt: string
      deviceClass: string
      verificationMethod: string
      unverified: boolean
      signedDocumentKeys: string[]
      excludedDocumentKeys: string[]
    }>
  }
}

export type QuestionnaireResponsesListResponse = {
  items: QuestionnaireResponseSummary[]
}

export type SubmitTestQuestionnaireRequest = {
  answers: QuestionnaireAnswers
  consentSeen?: Record<string, { version: number; contentHash: string }>
}

export type SubmitTestQuestionnaireResponse = {
  responseId: number
  status: 'submitted'
  scores: StoredScore[]
  scoringProvenance: ScoringProvenance[]
}

export type CreateTestAssignmentRequest = {
  definitionSlug: string
  definitionVersion?: number
  /** Delivery app hint for audit; optional. */
  surface?: 'care' | 'apex' | 'web'
}

export type CreateTestAssignmentResponse = {
  assignmentSlug: string
  grantToken?: string
  devLinkUrl?: string
}
