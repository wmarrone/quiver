import { In, type DataSource, type EntityManager } from 'typeorm'
import type { ConsentType } from '@quiver/types'
import { ConsentDecision } from '../../entities/ConsentDecision'
import { ConsentDocumentVersion } from '../../entities/ConsentDocumentVersion'
import { ConsentServed } from '../../entities/ConsentServed'
import { ConsentWithdrawal } from '../../entities/ConsentWithdrawal'
import { WorkflowAssignment } from '../../entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../entities/WorkflowAssignmentItem'
import { WorkflowResponse } from '../../entities/WorkflowResponse'
import { consentQuestions, resolveOpenVersion } from './consentDocumentService'
import { ConsentRuleError, formatConsentCopy } from './consentText'

export type ConsentPresentation = {
  title: string
  summary: string
  body: string
  versionNumber: number
  contentHash: string
}

export type ConsentSeen = { version: number; contentHash: string }

type RepoSource = DataSource | EntityManager

export type VerifiedConsentVersion = {
  questionId: string
  versionId: number
  contentHash: string
}

function seenMap(raw: unknown): Record<string, ConsentSeen> {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, ConsentSeen> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (value == null || typeof value !== 'object') continue
    const version = (value as { version?: unknown }).version
    const contentHash = (value as { contentHash?: unknown }).contentHash
    if (typeof version === 'number' && typeof contentHash === 'string') {
      out[key] = { version, contentHash }
    }
  }
  return out
}

export function parseConsentSeen(raw: unknown): Record<string, ConsentSeen> {
  return seenMap(raw)
}

async function decidedVersion(
  dataSource: DataSource,
  responseId: number,
  questionId: string,
): Promise<ConsentDocumentVersion | null> {
  const decision = await dataSource.getRepository(ConsentDecision).findOne({
    where: { workflowResponseId: responseId, questionId },
  })
  if (decision == null) return null
  return dataSource.getRepository(ConsentDocumentVersion).findOne({
    where: { id: decision.consentDocumentVersionId },
  })
}

export async function presentConsent(
  dataSource: DataSource,
  input: {
    orgId: number
    schema: unknown
    response: WorkflowResponse | null
    recordServed: boolean
  },
): Promise<Record<string, ConsentPresentation>> {
  const out: Record<string, ConsentPresentation> = {}
  for (const question of consentQuestions(input.schema)) {
    const decided =
      input.response?.status === 'submitted'
        ? await decidedVersion(dataSource, input.response.id, question.id)
        : null
    const version =
      decided ?? (await resolveOpenVersion(dataSource, input.orgId, question.documentKey))
    if (
      input.recordServed &&
      input.response != null &&
      input.response.status === 'in_progress' &&
      decided == null
    ) {
      const existing = await dataSource.getRepository(ConsentServed).findOne({
        where: {
          workflowResponseId: input.response.id,
          questionId: question.id,
          consentDocumentVersionId: version.id,
        },
      })
      if (existing == null) {
        await dataSource.getRepository(ConsentServed).save(
          dataSource.getRepository(ConsentServed).create({
            workflowResponseId: input.response.id,
            questionId: question.id,
            consentDocumentVersionId: version.id,
            contentHash: version.contentHash,
            servedAt: new Date(),
          }),
        )
      }
    }
    out[question.id] = {
      title: version.title,
      summary: version.summary,
      body: version.body,
      versionNumber: version.versionNumber,
      contentHash: version.contentHash,
    }
  }
  return out
}

export async function assertConsentSeen(
  dataSource: RepoSource,
  input: {
    orgId: number
    schema: unknown
    responseId: number
    seen: Record<string, ConsentSeen>
    requireServedRow: boolean
  },
): Promise<VerifiedConsentVersion[]> {
  const verified: VerifiedConsentVersion[] = []
  for (const question of consentQuestions(input.schema)) {
    const current = await resolveOpenVersion(dataSource, input.orgId, question.documentKey)
    const seen = input.seen[question.id]
    if (
      seen == null ||
      seen.version !== current.versionNumber ||
      seen.contentHash !== current.contentHash
    ) {
      throw new ConsentRuleError(409, 'consent-version-changed', 'Consent text changed')
    }
    if (input.requireServedRow) {
      const served = await dataSource.getRepository(ConsentServed).findOne({
        where: {
          workflowResponseId: input.responseId,
          questionId: question.id,
          consentDocumentVersionId: current.id,
          contentHash: current.contentHash,
        },
      })
      if (served == null) {
        throw new ConsentRuleError(409, 'consent-version-changed', 'Consent text changed')
      }
    }
    verified.push({
      questionId: question.id,
      versionId: current.id,
      contentHash: current.contentHash,
    })
  }
  return verified
}

export async function writeConsentDecisions(
  dataSource: RepoSource,
  input: {
    schema: unknown
    responseId: number
    answers: Record<string, unknown>
    verified: readonly VerifiedConsentVersion[]
    ip: string | null
    userAgent: string | null
  },
): Promise<void> {
  const verifiedByQuestion = new Map(input.verified.map((row) => [row.questionId, row]))
  for (const question of consentQuestions(input.schema)) {
    const answer = input.answers[question.id]
    if (answer !== 'agree' && answer !== 'decline') continue
    const version = verifiedByQuestion.get(question.id)
    if (version == null) {
      throw new ConsentRuleError(409, 'consent-version-changed', 'Consent text changed')
    }
    const existing = await dataSource.getRepository(ConsentDecision).findOne({
      where: { workflowResponseId: input.responseId, questionId: question.id },
    })
    if (existing != null) continue
    await dataSource.getRepository(ConsentDecision).save(
      dataSource.getRepository(ConsentDecision).create({
        workflowResponseId: input.responseId,
        questionId: question.id,
        consentDocumentVersionId: version.versionId,
        contentHash: version.contentHash,
        decision: answer,
        withdrawable: answer === 'agree' && question.required === false,
        ip: input.ip,
        userAgent: input.userAgent,
        createdAt: new Date(),
      }),
    )
  }
}

export async function consentCopyForResponse(
  dataSource: DataSource,
  responseId: number,
): Promise<{ text: string; versionIds: number[] } | null> {
  const decisions = await dataSource.getRepository(ConsentDecision).find({
    where: { workflowResponseId: responseId },
    order: { id: 'ASC' },
  })
  if (decisions.length === 0) return null
  const parts: string[] = []
  for (const decision of decisions) {
    const version = await dataSource.getRepository(ConsentDocumentVersion).findOne({
      where: { id: decision.consentDocumentVersionId },
    })
    if (version == null) continue
    parts.push(
      formatConsentCopy({
        title: version.title,
        summary: version.summary,
        body: version.body,
        decision: decision.decision,
        versionNumber: version.versionNumber,
        contentHash: version.contentHash,
        recordedAt: decision.createdAt,
      }),
    )
  }
  if (parts.length === 0) return null
  return {
    text: parts.join('\n'),
    versionIds: decisions.map((decision) => decision.consentDocumentVersionId),
  }
}

export async function staffConsentCopy(
  dataSource: DataSource,
  input: { ownerOrgId: number; assignmentSlug: string; itemId: number },
): Promise<{ text: string; responseId: number; versionIds: number[] }> {
  const assignment = await dataSource.getRepository(WorkflowAssignment).findOne({
    where: { slug: input.assignmentSlug, ownerOrgId: input.ownerOrgId },
  })
  if (assignment == null) throw new ConsentRuleError(404, 'not-found', 'Assignment not found')
  const item = await dataSource.getRepository(WorkflowAssignmentItem).findOne({
    where: { id: input.itemId, workflowAssignmentId: assignment.id },
  })
  if (item == null) throw new ConsentRuleError(404, 'not-found', 'Item not found')
  const response = await dataSource.getRepository(WorkflowResponse).findOne({
    where: { workflowAssignmentItemId: item.id },
  })
  if (response == null) throw new ConsentRuleError(404, 'not-found', 'Response not found')
  const copy = await consentCopyForResponse(dataSource, response.id)
  if (copy == null) throw new ConsentRuleError(404, 'not-found', 'No consent copy')
  return {
    text: copy.text,
    responseId: response.id,
    versionIds: copy.versionIds,
  }
}

export async function withdrawConsent(
  dataSource: DataSource,
  input: {
    ownerOrgId: number
    assignmentSlug: string
    itemId: number
    questionId: string
    actorUserId: number
  },
): Promise<{ consentDecisionId: number; versionId: number }> {
  const assignment = await dataSource.getRepository(WorkflowAssignment).findOne({
    where: { slug: input.assignmentSlug, ownerOrgId: input.ownerOrgId },
  })
  if (assignment == null) throw new ConsentRuleError(404, 'not-found', 'Assignment not found')
  const item = await dataSource.getRepository(WorkflowAssignmentItem).findOne({
    where: { id: input.itemId, workflowAssignmentId: assignment.id },
  })
  if (item == null) throw new ConsentRuleError(404, 'not-found', 'Item not found')
  const response = await dataSource.getRepository(WorkflowResponse).findOne({
    where: { workflowAssignmentItemId: item.id },
  })
  if (response == null) throw new ConsentRuleError(404, 'not-found', 'Response not found')
  const decision = await dataSource.getRepository(ConsentDecision).findOne({
    where: { workflowResponseId: response.id, questionId: input.questionId },
  })
  if (decision == null || !decision.withdrawable) {
    throw new ConsentRuleError(409, 'conflict', 'This consent cannot be withdrawn')
  }
  const existing = await dataSource.getRepository(ConsentWithdrawal).findOne({
    where: { consentDecisionId: decision.id },
  })
  if (existing != null) throw new ConsentRuleError(409, 'conflict', 'Consent is already withdrawn')
  const saved = await dataSource.getRepository(ConsentWithdrawal).save(
    dataSource.getRepository(ConsentWithdrawal).create({
      consentDecisionId: decision.id,
      actorUserId: input.actorUserId,
      createdAt: new Date(),
    }),
  )
  return {
    consentDecisionId: saved.consentDecisionId,
    versionId: decision.consentDocumentVersionId,
  }
}

export type ConsentDecisionState = {
  questionId: string
  withdrawable: boolean
  withdrawnAt: string | null
}

export async function consentDecisionStates(
  dataSource: DataSource,
  responseId: number,
): Promise<ConsentDecisionState[]> {
  const decisions = await dataSource.getRepository(ConsentDecision).find({
    where: { workflowResponseId: responseId },
    order: { id: 'ASC' },
  })
  if (decisions.length === 0) return []
  const withdrawals = await dataSource.getRepository(ConsentWithdrawal).find({
    where: { consentDecisionId: In(decisions.map((row) => row.id)) },
  })
  const withdrawnAt = new Map(
    withdrawals.map((row) => [row.consentDecisionId, row.createdAt.toISOString()]),
  )
  return decisions.map((row) => ({
    questionId: row.questionId,
    withdrawable: row.withdrawable,
    withdrawnAt: withdrawnAt.get(row.id) ?? null,
  }))
}

export async function responseHasConsentEvidence(
  dataSource: DataSource,
  responseId: number,
): Promise<boolean> {
  const served = await dataSource.getRepository(ConsentServed).count({
    where: { workflowResponseId: responseId },
  })
  if (served > 0) return true
  const decisions = await dataSource.getRepository(ConsentDecision).count({
    where: { workflowResponseId: responseId },
  })
  return decisions > 0
}

export async function effectiveConsentChoice(
  dataSource: DataSource,
  orgId: number,
  patientId: number,
  consentType: ConsentType,
): Promise<'opted_in' | 'opted_out'> {
  if (consentType !== 'marketing' && consentType !== 'photo_video') return 'opted_out'
  const rows = await dataSource
    .getRepository(ConsentDecision)
    .createQueryBuilder('d')
    .innerJoin(ConsentDocumentVersion, 'v', 'v.id = d.consent_document_version_id')
    .innerJoin(WorkflowResponse, 'r', 'r.id = d.workflow_response_id')
    .innerJoin(WorkflowAssignmentItem, 'item', 'item.id = r.workflow_assignment_item_id')
    .innerJoin(WorkflowAssignment, 'a', 'a.id = item.workflow_assignment_id')
    .leftJoin(ConsentWithdrawal, 'w', 'w.consent_decision_id = d.id')
    .where('a.owner_org_id = :orgId', { orgId })
    .andWhere('a.subject_patient_id = :patientId', { patientId })
    .andWhere('r.is_test = 0')
    .andWhere('v.consent_type = :consentType', { consentType })
    .orderBy('r.submitted_at', 'DESC')
    .addOrderBy('d.id', 'DESC')
    .select(['d.decision AS decision', 'w.id AS withdrawal_id'])
    .limit(1)
    .getRawOne<{ decision: string; withdrawal_id: number | null }>()
  if (rows == null || rows.decision !== 'agree' || rows.withdrawal_id != null) return 'opted_out'
  return 'opted_in'
}
