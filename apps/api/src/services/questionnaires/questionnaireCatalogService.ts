import type { DataSource } from 'typeorm'
import { IsNull } from 'typeorm'
import type {
  QuestionnaireAnswers,
  QuestionnaireSchema,
  StoredScore,
  ScoringProvenance,
  WorkflowDeliveryApp,
} from '@quiver/types'
import { questionnaireSchema, parseQuestionnaireSchema } from '@quiver/types'
import type { Principal } from '../../types/principal'
import { WorkflowDefinition } from '../../entities/WorkflowDefinition'
import { WorkflowAssignment } from '../../entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../entities/WorkflowAssignmentItem'
import { WorkflowResponse } from '../../entities/WorkflowResponse'
import { computeScores, validateResponseForSubmit } from '../questionnaires'
import {
  createMagicLinkGrant,
  defaultAssignmentExpiresAt,
  verificationRequiredForPolicy,
} from '../guest/workflowGrantService'
import { resolveOwnerOrgId } from '../workflows/workflowAssignmentService'
import {
  assertDefinitionAssignable,
  resolveIsAssignableForNewDraft,
} from '../workflows/assignableDefinitionGuard'
import {
  assertCatalogConsentPublishable,
  consentQuestions,
} from '../consent/consentDocumentService.js'
import { assertConsentSeen, responseHasConsentEvidence } from '../consent/consentResponseService.js'
import {
  assertSignatureCatalogPublishable,
  assertSignaturePhi,
  responseHasAttestation,
} from '../signature/attestationService.js'

export function toCatalogEntry(def: WorkflowDefinition) {
  return {
    slug: def.slug,
    version: def.version,
    title: def.title,
    status: def.status,
    isPhi: def.isPhi,
    isAssignable: def.isAssignable,
    ownerOrgId: def.ownerOrgId,
    metadata: def.schema.metadata,
    createdAt: def.createdAt.toISOString(),
    updatedAt: def.updatedAt.toISOString(),
    deactivatedAt: def.deactivatedAt?.toISOString() ?? null,
  }
}

export async function listAllQuestionnaires(dataSource: DataSource): Promise<WorkflowDefinition[]> {
  return dataSource.getRepository(WorkflowDefinition).find({
    where: { deactivatedAt: IsNull() },
    order: { slug: 'ASC', version: 'DESC' },
  })
}

export async function getQuestionnaireBySlugVersion(
  dataSource: DataSource,
  slug: string,
  version: number,
): Promise<WorkflowDefinition | null> {
  return dataSource.getRepository(WorkflowDefinition).findOne({
    where: { slug, version },
  })
}

/** Most recent version for a slug regardless of status; used for slug-scoped views. */
export async function getLatestQuestionnaireBySlug(
  dataSource: DataSource,
  slug: string,
): Promise<WorkflowDefinition | null> {
  return dataSource.getRepository(WorkflowDefinition).findOne({
    where: { slug },
    order: { version: 'DESC' },
  })
}

export async function getLatestDraft(
  dataSource: DataSource,
  slug: string,
): Promise<WorkflowDefinition | null> {
  return dataSource.getRepository(WorkflowDefinition).findOne({
    where: { slug, status: 'draft', deactivatedAt: IsNull() },
    order: { version: 'DESC' },
  })
}

export async function getNextVersion(dataSource: DataSource, slug: string): Promise<number> {
  const latest = await dataSource.getRepository(WorkflowDefinition).findOne({
    where: { slug },
    order: { version: 'DESC' },
  })
  return (latest?.version ?? 0) + 1
}

export async function createQuestionnaireDraft(
  dataSource: DataSource,
  input: { slug: string; title: string; schema: QuestionnaireSchema; isPhi?: boolean },
): Promise<WorkflowDefinition> {
  const parsed = questionnaireSchema.parse(input.schema)
  assertSignaturePhi(parsed, input.isPhi ?? false)
  const existingDraft = await getLatestDraft(dataSource, input.slug)
  if (existingDraft != null) {
    throw new Error('A draft already exists for this slug')
  }
  const version = await getNextVersion(dataSource, input.slug)
  const isAssignable = await resolveIsAssignableForNewDraft(dataSource, input.slug)
  const def = dataSource.getRepository(WorkflowDefinition).create({
    slug: input.slug,
    version,
    title: input.title,
    schema: parsed,
    isPhi: input.isPhi ?? false,
    isAssignable,
    status: 'draft',
    ownerOrgId: null,
    deactivatedAt: null,
  })
  return dataSource.getRepository(WorkflowDefinition).save(def)
}

export async function publishQuestionnaire(
  dataSource: DataSource,
  slug: string,
  version?: number,
): Promise<WorkflowDefinition> {
  let def: WorkflowDefinition | null
  if (version != null) {
    def = await getQuestionnaireBySlugVersion(dataSource, slug, version)
  } else {
    def = await getLatestDraft(dataSource, slug)
  }
  if (def == null) throw new Error('Questionnaire not found')
  if (def.status !== 'draft') throw new Error('Only draft versions can be published')
  await assertCatalogConsentPublishable(dataSource, def.schema)
  assertSignaturePhi(def.schema, def.isPhi)
  await assertSignatureCatalogPublishable(dataSource, def.schema)
  def.status = 'published'
  return dataSource.getRepository(WorkflowDefinition).save(def)
}

export async function deprecateQuestionnaire(
  dataSource: DataSource,
  slug: string,
  version: number,
): Promise<WorkflowDefinition> {
  const def = await getQuestionnaireBySlugVersion(dataSource, slug, version)
  if (def == null) throw new Error('Questionnaire not found')
  if (def.status !== 'published') throw new Error('Only published versions can be deprecated')
  def.status = 'retired'
  return dataSource.getRepository(WorkflowDefinition).save(def)
}

export async function listQuestionnaireResponses(
  dataSource: DataSource,
  opts: { excludeTest?: boolean; slug: string; version?: number; ownerOrgId: number },
) {
  const qb = dataSource
    .getRepository(WorkflowResponse)
    .createQueryBuilder('r')
    .innerJoinAndSelect('r.workflowAssignmentItem', 'item')
    .innerJoinAndSelect('item.workflowDefinition', 'def')
    .innerJoin('item.workflowAssignment', 'assignment')
    .where('def.slug = :slug', { slug: opts.slug })
    .andWhere('assignment.ownerOrgId = :ownerOrgId', { ownerOrgId: opts.ownerOrgId })
    .orderBy('def.version', 'DESC')
    .addOrderBy('r.updated_at', 'DESC')

  // When omitted, list responses across every version of the slug.
  if (opts.version != null) {
    qb.andWhere('def.version = :version', { version: opts.version })
  }

  if (opts.excludeTest !== false) {
    qb.andWhere('r.is_test = 0')
  }

  const rows = await qb.getMany()
  return rows.map((r) => ({
    response: r,
    item: r.workflowAssignmentItem,
    definition: r.workflowAssignmentItem.workflowDefinition,
  }))
}

export async function getQuestionnaireResponseById(
  dataSource: DataSource,
  id: number,
  opts?: { ownerOrgId?: number },
) {
  const qb = dataSource
    .getRepository(WorkflowResponse)
    .createQueryBuilder('r')
    .innerJoinAndSelect('r.workflowAssignmentItem', 'item')
    .innerJoinAndSelect('item.workflowDefinition', 'def')
    .innerJoinAndSelect('item.workflowAssignment', 'assignment')
    .where('r.id = :id', { id })
  if (opts?.ownerOrgId != null) {
    qb.andWhere('assignment.ownerOrgId = :ownerOrgId', { ownerOrgId: opts.ownerOrgId })
  }
  return qb.getOne()
}

export async function deleteTestResponse(
  dataSource: DataSource,
  id: number,
  opts: { ownerOrgId: number },
): Promise<'deleted' | 'missing' | 'kept'> {
  const response = await getQuestionnaireResponseById(dataSource, id, {
    ownerOrgId: opts.ownerOrgId,
  })
  if (response == null || !response.isTest) return 'missing'
  if (await responseHasConsentEvidence(dataSource, response.id)) return 'kept'
  if (await responseHasAttestation(dataSource, response.id)) return 'kept'
  await dataSource.getRepository(WorkflowResponse).remove(response)
  return 'deleted'
}

export type SubmitTestResponseResult = {
  responseId: number
  scores: StoredScore[]
  scoringProvenance: ScoringProvenance[]
}

function resolveDeliveryApp(surface?: 'care' | 'apex' | 'web'): WorkflowDeliveryApp {
  if (surface === 'care') return 'care'
  return 'apex'
}

function assertDefinitionTestable(def: WorkflowDefinition): void {
  if (def.deactivatedAt != null) throw new Error('Questionnaire is deactivated')
  assertDefinitionAssignable(def)
  if (def.status === 'draft' || def.status === 'published') return
  throw new Error('Only draft or published questionnaires can be tested')
}

/** Admin test runner: validate, score, and store a standalone test response. */
export async function submitTestResponse(
  dataSource: DataSource,
  principal: Principal,
  slug: string,
  version: number,
  answers: QuestionnaireAnswers,
  consentSeen?: Record<string, { version: number; contentHash: string }>,
): Promise<SubmitTestResponseResult> {
  const def = await getQuestionnaireBySlugVersion(dataSource, slug, version)
  if (def == null) throw new Error('Questionnaire not found')
  assertDefinitionTestable(def)
  if (consentQuestions(def.schema).length > 0) {
    await assertConsentSeen(dataSource, {
      orgId: resolveOwnerOrgId(principal),
      schema: def.schema,
      responseId: 0,
      seen: consentSeen ?? {},
      requireServedRow: false,
    })
  }

  const validation = validateResponseForSubmit(def.schema, answers)
  if (!validation.ok) {
    throw new ValidationFailedError(validation.errors)
  }

  const { scores, provenance } = computeScores(def.schema, validation.answers)
  const ownerOrgId = resolveOwnerOrgId(principal)

  const assignment = dataSource.getRepository(WorkflowAssignment).create({
    ownerOrgId,
    createdByUserId: principal.userId,
    createdInOrgId: principal.orgId,
    recipientName: 'Test Respondent',
    recipientEmail: null,
    recipientPhone: null,
    subjectPatientId: null,
    deliveryApp: 'apex',
    deliveryMethod: 'link_only',
    verificationPolicy: 'none',
    status: 'completed',
    expiresAt: defaultAssignmentExpiresAt(),
    completedAt: new Date(),
    isTest: true,
    deactivatedAt: null,
  })
  await dataSource.getRepository(WorkflowAssignment).save(assignment)

  const item = dataSource.getRepository(WorkflowAssignmentItem).create({
    workflowAssignmentId: assignment.id,
    workflowDefinitionId: def.id,
    definitionVersion: def.version,
    sequence: 0,
    isRequired: true,
    prerequisiteItemId: null,
    status: 'submitted',
    completedAt: new Date(),
  })
  await dataSource.getRepository(WorkflowAssignmentItem).save(item)

  const now = new Date()
  const response = dataSource.getRepository(WorkflowResponse).create({
    workflowAssignmentItemId: item.id,
    answers: validation.answers,
    scores,
    scoringProvenance: provenance,
    status: 'submitted',
    submittedAt: now,
    isTest: true,
  })
  await dataSource.getRepository(WorkflowResponse).save(response)

  return { responseId: response.id, scores, scoringProvenance: provenance }
}

export class ValidationFailedError extends Error {
  constructor(readonly errors: Array<{ questionId: string; message: string }>) {
    super('Validation failed')
    this.name = 'ValidationFailedError'
  }
}

/** Create a test assignment + magic link grant for guest delivery apps (Care/Apex). */
export async function createTestAssignmentWithGrant(
  dataSource: DataSource,
  principal: Principal,
  input: { definitionSlug: string; definitionVersion?: number; surface?: 'care' | 'apex' | 'web' },
): Promise<{ assignment: WorkflowAssignment; rawToken: string }> {
  const version = input.definitionVersion ?? 1
  const def = await getQuestionnaireBySlugVersion(dataSource, input.definitionSlug, version)
  if (def == null) throw new Error('Questionnaire not found')
  assertDefinitionTestable(def)

  const ownerOrgId = resolveOwnerOrgId(principal)
  const deliveryApp = resolveDeliveryApp(input.surface)
  const assignment = dataSource.getRepository(WorkflowAssignment).create({
    ownerOrgId,
    createdByUserId: principal.userId,
    createdInOrgId: principal.orgId,
    recipientName: 'Test Respondent',
    recipientEmail: null,
    recipientPhone: null,
    subjectPatientId: null,
    deliveryApp,
    deliveryMethod: 'link_only',
    verificationPolicy: 'none',
    status: 'issued',
    expiresAt: defaultAssignmentExpiresAt(),
    completedAt: null,
    isTest: true,
    deactivatedAt: null,
  })
  await dataSource.getRepository(WorkflowAssignment).save(assignment)

  const item = dataSource.getRepository(WorkflowAssignmentItem).create({
    workflowAssignmentId: assignment.id,
    workflowDefinitionId: def.id,
    definitionVersion: def.version,
    sequence: 0,
    isRequired: true,
    prerequisiteItemId: null,
    status: 'pending',
    completedAt: null,
  })
  await dataSource.getRepository(WorkflowAssignmentItem).save(item)

  const { rawToken } = await createMagicLinkGrant(dataSource, {
    assignmentId: assignment.id,
    issuedByUserId: principal.userId,
    expiresAt: assignment.expiresAt,
    verificationRequired: verificationRequiredForPolicy(assignment.verificationPolicy),
  })

  return { assignment, rawToken }
}

export function parseSchemaForStorage(raw: unknown): QuestionnaireSchema {
  return parseQuestionnaireSchema(raw)
}
