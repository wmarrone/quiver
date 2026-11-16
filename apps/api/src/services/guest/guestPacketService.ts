import type { DataSource, EntityManager } from 'typeorm'
import {
  isSignatureQuestion,
  nfcValue,
  parseQuestionnaireSchema,
  type QuestionnaireAnswers,
} from '@quiver/types'
import type { GuestPrincipal } from '../../types/guestPrincipal'
import { WorkflowAssignment } from '../../entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../entities/WorkflowAssignmentItem'
import { WorkflowResponse } from '../../entities/WorkflowResponse'
import { isGuestVerified } from './guestSession'
import { loadAssignmentItemsWithDefinitions } from './workflowGrantService'
import { computeScores, validateResponseForSubmit } from '../questionnaires'
import {
  writeConsentDecisions,
  type VerifiedConsentVersion,
} from '../consent/consentResponseService'
import {
  assertSignaturesMatchSubmit,
  lockResponse,
  writeAckAttestations,
  type AttestContext,
} from '../signature/attestationService'

export async function buildPacketResponse(
  dataSource: DataSource,
  assignmentId: number,
  principal: GuestPrincipal,
) {
  const assignment = await dataSource.getRepository(WorkflowAssignment).findOne({
    where: { id: assignmentId },
  })
  if (assignment == null) {
    throw new Error('Assignment not found')
  }
  const rows = await loadAssignmentItemsWithDefinitions(dataSource, assignmentId)
  const verified = isGuestVerified(principal)
  // Hide recipient name until step-up verification completes (unless policy is `none`).
  const showRecipientName = verified || assignment.verificationPolicy === 'none'
  return {
    assignmentSlug: assignment.slug,
    recipientName: showRecipientName ? assignment.recipientName : null,
    status: assignment.status,
    expiresAt: assignment.expiresAt.toISOString(),
    completedAt: assignment.completedAt?.toISOString() ?? null,
    verified,
    verificationPolicy: assignment.verificationPolicy,
    kiosk: principal.kiosk,
    items: rows.map(({ item, definition, response }) => ({
      id: item.id,
      sequence: item.sequence,
      isRequired: item.isRequired,
      status: item.status,
      title: definition.title,
      isPhi: definition.isPhi,
      gated: definition.isPhi && !verified,
      hasDraft: response != null && response.status === 'in_progress',
    })),
  }
}

export async function loadGuestItemDetail(
  dataSource: DataSource | EntityManager,
  itemId: number,
  principal: GuestPrincipal,
) {
  const item = await dataSource.getRepository(WorkflowAssignmentItem).findOne({
    where: { id: itemId, workflowAssignmentId: principal.assignmentId },
    relations: { workflowDefinition: true, workflowAssignment: true },
  })
  if (item == null) return null
  const definition = item.workflowDefinition
  const verified = isGuestVerified(principal)
  if (definition.isPhi && !verified) {
    return { gated: true as const, item, definition, response: null }
  }
  const response = await dataSource.getRepository(WorkflowResponse).findOne({
    where: { workflowAssignmentItemId: item.id },
  })
  return {
    gated: false as const,
    item,
    definition,
    response,
  }
}

export async function ensureGuestItemResponse(
  dataSource: DataSource | EntityManager,
  item: WorkflowAssignmentItem,
  isTest = false,
): Promise<WorkflowResponse> {
  const repo = dataSource.getRepository(WorkflowResponse)
  let response = await repo.findOne({
    where: { workflowAssignmentItemId: item.id },
  })
  if (response == null) {
    response = repo.create({
      workflowAssignmentItemId: item.id,
      answers: {},
      scores: null,
      scoringProvenance: null,
      status: 'in_progress',
      submittedAt: null,
      isTest,
    })
    try {
      await repo.save(response)
    } catch {
      response = await repo.findOne({ where: { workflowAssignmentItemId: item.id } })
      if (response == null) throw new Error('Unable to create response')
    }
  }
  if (item.status === 'pending') {
    item.status = 'in_progress'
    await dataSource.getRepository(WorkflowAssignmentItem).save(item)
  }
  return response
}

export function storedGuestAnswers(
  schemaRaw: unknown,
  answers: Record<string, unknown>,
): QuestionnaireAnswers {
  const next: Record<string, unknown> = { ...answers }
  try {
    const schema = parseQuestionnaireSchema(schemaRaw)
    for (const question of schema.questions) {
      if (!isSignatureQuestion(question) || !Object.hasOwn(next, question.id)) continue
      const value = next[question.id]
      if (value == null || typeof value !== 'object') continue
      next[question.id] = { accepted: (value as { accepted?: unknown }).accepted === true }
    }
  } catch {
    // An unreadable schema is stored as given. Signature text is stripped when it parses.
  }
  return nfcValue(next) as QuestionnaireAnswers
}

export async function saveItemDraft(
  dataSource: DataSource,
  itemId: number,
  principal: GuestPrincipal,
  answers: Record<string, unknown>,
) {
  const detail = await loadGuestItemDetail(dataSource, itemId, principal)
  if (detail == null) return { ok: false as const, reason: 'not_found' as const }
  if (detail.gated) return { ok: false as const, reason: 'verification_required' as const }
  const assignmentRepo = dataSource.getRepository(WorkflowAssignment)
  const assignment = await assignmentRepo.findOne({ where: { id: principal.assignmentId } })
  const response = await ensureGuestItemResponse(
    dataSource,
    detail.item,
    assignment?.isTest ?? false,
  )
  if (response.status === 'submitted') {
    return { ok: false as const, reason: 'already_submitted' as const }
  }
  response.answers = storedGuestAnswers(detail.definition.schema, answers)
  await dataSource.getRepository(WorkflowResponse).save(response)
  if (assignment != null && assignment.status === 'issued') {
    assignment.status = 'in_progress'
    await assignmentRepo.save(assignment)
  }
  return { ok: true as const, item: detail.item, response }
}

export async function submitItem(
  dataSource: DataSource | EntityManager,
  itemId: number,
  principal: GuestPrincipal,
  answers?: Record<string, unknown>,
) {
  const detail = await loadGuestItemDetail(dataSource, itemId, principal)
  if (detail == null) return { ok: false as const, reason: 'not_found' as const }
  if (detail.gated) return { ok: false as const, reason: 'verification_required' as const }

  if (detail.item.prerequisiteItemId != null) {
    const prereq = await dataSource.getRepository(WorkflowAssignmentItem).findOne({
      where: {
        id: detail.item.prerequisiteItemId,
        workflowAssignmentId: principal.assignmentId,
      },
    })
    if (prereq == null || prereq.status !== 'submitted') {
      return { ok: false as const, reason: 'prerequisite_incomplete' as const }
    }
  }

  const assignment = await dataSource.getRepository(WorkflowAssignment).findOne({
    where: { id: principal.assignmentId },
  })

  const response = await ensureGuestItemResponse(
    dataSource,
    detail.item,
    assignment?.isTest ?? false,
  )
  if (response.status === 'submitted') {
    return { ok: false as const, reason: 'already_submitted' as const }
  }

  const validation = validateResponseForSubmit(
    detail.definition.schema,
    answers ?? (response.answers as Record<string, unknown>),
  )
  if (!validation.ok) {
    return {
      ok: false as const,
      reason: 'validation_failed' as const,
      errors: validation.errors,
    }
  }

  let scores = null
  let scoringProvenance = null
  try {
    const computed = computeScores(detail.definition.schema, validation.answers)
    scores = computed.scores
    scoringProvenance = computed.provenance
  } catch {
    return { ok: false as const, reason: 'scoring_failed' as const }
  }

  const now = new Date()
  response.status = 'submitted'
  response.submittedAt = now
  response.answers = nfcValue(validation.answers) as QuestionnaireAnswers
  response.scores = scores
  response.scoringProvenance = scoringProvenance
  await dataSource.getRepository(WorkflowResponse).save(response)
  detail.item.status = 'submitted'
  detail.item.completedAt = now
  await dataSource.getRepository(WorkflowAssignmentItem).save(detail.item)
  return { ok: true as const, item: detail.item, response, scores }
}

/** Submit the item and its consent decisions in one transaction. */
export async function submitGuestItem(
  dataSource: DataSource,
  itemId: number,
  principal: GuestPrincipal,
  answers: Record<string, unknown> | undefined,
  consent: {
    schema: unknown
    verified: readonly VerifiedConsentVersion[]
    ip: string | null
    userAgent: string | null
    agreedQuestionIds: readonly string[]
  } | null,
  signature: AttestContext | null,
) {
  return dataSource.transaction(async (manager) => {
    if (signature != null) {
      const locked = await lockResponse(manager, signature.responseId)
      if (locked == null || locked.status !== 'in_progress') {
        return { ok: false as const, reason: 'already_submitted' as const }
      }
      const validation = validateResponseForSubmit(
        signature.schema,
        answers ?? (signature.answers as Record<string, unknown>),
      )
      if (!validation.ok) {
        return {
          ok: false as const,
          reason: 'validation_failed' as const,
          errors: validation.errors,
        }
      }
      await assertSignaturesMatchSubmit(manager, { ...signature, answers: validation.answers })
    }
    const submitted = await submitItem(manager, itemId, principal, answers)
    if (submitted.ok && consent != null) {
      await writeConsentDecisions(manager, {
        schema: consent.schema,
        responseId: submitted.response.id,
        answers: submitted.response.answers,
        verified: consent.verified,
        ip: consent.ip,
        userAgent: consent.userAgent,
      })
    }
    if (submitted.ok && signature != null && consent != null) {
      await writeAckAttestations(manager, {
        ...signature,
        responseId: submitted.response.id,
        answers: submitted.response.answers as Record<string, unknown>,
        agreedQuestionIds: consent.agreedQuestionIds,
      })
    }
    return submitted
  })
}
