import type { DataSource } from 'typeorm'
import { IsNull } from 'typeorm'
import { isActivePatient } from '../cdr/activePatient'
import type { Principal } from '../../types/principal'
import {
  emailField,
  normalizeUsPhone,
  type WorkflowDeliveryApp,
  type WorkflowDeliveryMethod,
  type WorkflowVerificationPolicy,
} from '@quiver/types'

/**
 * TODO: introduce a full create/patch WorkflowAssignment Zod schema (items[],
 * delivery enums, etc.) and move recipient contact validation onto it. Until
 * then this service is the chokepoint for recipientEmail / recipientPhone.
 */

function normalizeRecipientEmail(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const parsed = emailField.safeParse(raw)
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'email is not a valid address')
  }
  return parsed.data
}

function normalizeRecipientPhone(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const r = normalizeUsPhone(raw)
  if (!r.ok) {
    throw new Error(r.message ?? 'phone is not a valid US number')
  }
  return r.value?.e164 ?? null
}
import { WorkflowAccessGrant } from '../../entities/WorkflowAccessGrant'
import { WorkflowAssignment } from '../../entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../entities/WorkflowAssignmentItem'
import { WorkflowResponse } from '../../entities/WorkflowResponse'
import { WorkflowDefinition } from '../../entities/WorkflowDefinition'
import { CdrPatient } from '../../entities/CdrPatient'
import { assertDefinitionAssignable, isDefinitionAssignable } from './assignableDefinitionGuard'
import { verificationPolicyNeedsKnowledge } from '../guest/guestVerificationService'
import { assertSignaturePhi, signatureQuestions } from '../signature/attestationService.js'
import {
  defaultAssignmentExpiresAt,
  loadAssignmentItemsWithDefinitions,
  verificationRequiredForPolicy,
} from '../guest/workflowGrantService'

const KNOWLEDGE_PATIENT_REQUIRED = 'Knowledge verification requires a subject patient'
const SUBJECT_PATIENT_NOT_FOUND = 'Subject patient not found'
const SUBJECT_PATIENT_DRAFT_ONLY = 'Subject patient can only be changed on draft assignments'

export async function resolveSubjectPatientId(
  dataSource: DataSource,
  ownerOrgId: number,
  input: { subjectPatientId?: number | null; subjectPatientSlug?: string | null },
): Promise<number | null> {
  const slug = input.subjectPatientSlug?.trim() ?? ''
  if (slug.length > 0) {
    const patient = await dataSource.getRepository(CdrPatient).findOne({
      where: { slug, orgId: ownerOrgId, deactivatedAt: IsNull() },
    })
    if (patient == null || !isActivePatient(patient)) throw new Error(SUBJECT_PATIENT_NOT_FOUND)
    return patient.id
  }
  if (typeof input.subjectPatientId === 'number') {
    const patient = await dataSource.getRepository(CdrPatient).findOne({
      where: { id: input.subjectPatientId, orgId: ownerOrgId, deactivatedAt: IsNull() },
    })
    if (patient == null || !isActivePatient(patient)) throw new Error(SUBJECT_PATIENT_NOT_FOUND)
    return patient.id
  }
  return null
}

function assertKnowledgeHasPatient(
  policy: WorkflowVerificationPolicy,
  subjectPatientId: number | null,
): void {
  if (verificationPolicyNeedsKnowledge(policy) && subjectPatientId == null) {
    throw new Error(KNOWLEDGE_PATIENT_REQUIRED)
  }
}

export type CreateAssignmentInput = {
  recipientName: string
  recipientEmail?: string | null
  recipientPhone?: string | null
  subjectPatientId?: number | null
  subjectPatientSlug?: string | null
  deliveryApp?: WorkflowDeliveryApp
  deliveryMethod?: WorkflowDeliveryMethod
  verificationPolicy?: WorkflowVerificationPolicy
  expiresAt?: Date
  items: Array<{
    definitionSlug: string
    definitionVersion?: number
    sequence?: number
    isRequired?: boolean
  }>
}

export function resolveOwnerOrgId(principal: Principal): number {
  return principal.effectiveOrgId ?? principal.orgId
}

export async function createAssignment(
  dataSource: DataSource,
  principal: Principal,
  input: CreateAssignmentInput,
): Promise<WorkflowAssignment> {
  const ownerOrgId = resolveOwnerOrgId(principal)
  const verificationPolicy = input.verificationPolicy ?? 'none'
  const subjectPatientId = await resolveSubjectPatientId(dataSource, ownerOrgId, {
    subjectPatientId: input.subjectPatientId,
    subjectPatientSlug: input.subjectPatientSlug,
  })
  assertKnowledgeHasPatient(verificationPolicy, subjectPatientId)
  const recipientEmail = normalizeRecipientEmail(input.recipientEmail ?? null)
  const recipientPhone = normalizeRecipientPhone(input.recipientPhone ?? null)
  const defRepo = dataSource.getRepository(WorkflowDefinition)
  // Resolve and validate every definition BEFORE creating the assignment so a
  // rejected non-assignable or missing definition writes zero rows (BH45R-1).
  const resolvedItems: Array<{
    row: CreateAssignmentInput['items'][number]
    def: WorkflowDefinition
  }> = []
  for (const row of input.items) {
    const version = row.definitionVersion ?? 1
    const def = await defRepo.findOne({
      where: { slug: row.definitionSlug, version, status: 'published' },
    })
    if (def == null) {
      throw new Error(`Workflow definition not found: ${row.definitionSlug} v${version}`)
    }
    assertDefinitionAssignable(def)
    resolvedItems.push({ row, def })
  }

  const assignment = dataSource.getRepository(WorkflowAssignment).create({
    ownerOrgId,
    createdByUserId: principal.userId,
    createdInOrgId: principal.orgId,
    recipientName: input.recipientName,
    recipientEmail,
    recipientPhone,
    subjectPatientId,
    deliveryApp: input.deliveryApp ?? 'apex',
    deliveryMethod: input.deliveryMethod ?? 'email',
    verificationPolicy,
    status: 'draft',
    expiresAt: input.expiresAt ?? defaultAssignmentExpiresAt(),
    completedAt: null,
    deactivatedAt: null,
  })
  await dataSource.getRepository(WorkflowAssignment).save(assignment)

  let seq = 0
  for (const { row, def } of resolvedItems) {
    const item = dataSource.getRepository(WorkflowAssignmentItem).create({
      workflowAssignmentId: assignment.id,
      workflowDefinitionId: def.id,
      definitionVersion: def.version,
      sequence: row.sequence ?? seq,
      isRequired: row.isRequired ?? true,
      prerequisiteItemId: null,
      status: 'pending',
      completedAt: null,
    })
    await dataSource.getRepository(WorkflowAssignmentItem).save(item)
    seq += 1
  }
  return assignment
}

export async function listAssignments(
  dataSource: DataSource,
  ownerOrgId: number,
): Promise<WorkflowAssignment[]> {
  return dataSource.getRepository(WorkflowAssignment).find({
    where: { ownerOrgId, deactivatedAt: IsNull() },
    order: { createdAt: 'DESC' },
  })
}

export async function getAssignmentBySlug(
  dataSource: DataSource,
  slug: string,
  ownerOrgId: number,
): Promise<WorkflowAssignment | null> {
  return dataSource.getRepository(WorkflowAssignment).findOne({
    where: { slug, ownerOrgId, deactivatedAt: IsNull() },
  })
}

export async function buildStaffAssignmentDetail(
  dataSource: DataSource,
  assignment: WorkflowAssignment,
) {
  const rows = await loadAssignmentItemsWithDefinitions(dataSource, assignment.id)
  const grants = await dataSource.getRepository(WorkflowAccessGrant).find({
    where: { workflowAssignmentId: assignment.id, revokedAt: IsNull() },
    order: { id: 'DESC' },
  })
  let subjectPatientSlug: string | null = null
  if (assignment.subjectPatientId != null) {
    const patient = await dataSource.getRepository(CdrPatient).findOne({
      where: { id: assignment.subjectPatientId },
      select: { slug: true },
    })
    subjectPatientSlug = patient?.slug ?? null
  }
  return {
    slug: assignment.slug,
    recipientName: assignment.recipientName,
    recipientEmail: assignment.recipientEmail,
    recipientPhone: assignment.recipientPhone,
    subjectPatientId: assignment.subjectPatientId,
    subjectPatientSlug,
    deliveryApp: assignment.deliveryApp,
    deliveryMethod: assignment.deliveryMethod,
    verificationPolicy: assignment.verificationPolicy,
    verificationRequired: verificationRequiredForPolicy(assignment.verificationPolicy),
    status: assignment.status,
    expiresAt: assignment.expiresAt.toISOString(),
    completedAt: assignment.completedAt?.toISOString() ?? null,
    createdInOrgId: assignment.createdInOrgId,
    ownerOrgId: assignment.ownerOrgId,
    items: rows.map(({ item, definition, response }) => ({
      id: item.id,
      sequence: item.sequence,
      isRequired: item.isRequired,
      status: item.status,
      definitionSlug: definition.slug,
      definitionVersion: definition.version,
      title: definition.title,
      isPhi: definition.isPhi,
      submittedAt: response?.submittedAt?.toISOString() ?? null,
    })),
    grants: grants.map((g) => ({
      id: g.id,
      grantType: g.grantType,
      expiresAt: g.expiresAt.toISOString(),
      useCount: g.useCount,
      maxUses: g.maxUses,
    })),
  }
}

export async function patchAssignment(
  dataSource: DataSource,
  assignment: WorkflowAssignment,
  patch: {
    recipientName?: string
    recipientEmail?: string | null
    recipientPhone?: string | null
    expiresAt?: Date
    subjectPatientId?: number | null
    subjectPatientSlug?: string | null
  },
): Promise<WorkflowAssignment> {
  if (patch.recipientName != null) assignment.recipientName = patch.recipientName
  if (patch.recipientEmail !== undefined) {
    assignment.recipientEmail = normalizeRecipientEmail(patch.recipientEmail)
  }
  if (patch.recipientPhone !== undefined) {
    assignment.recipientPhone = normalizeRecipientPhone(patch.recipientPhone)
  }
  if (patch.expiresAt != null) assignment.expiresAt = patch.expiresAt
  if (patch.subjectPatientSlug !== undefined || patch.subjectPatientId !== undefined) {
    if (assignment.status !== 'draft') {
      throw new Error(SUBJECT_PATIENT_DRAFT_ONLY)
    }
    assignment.subjectPatientId = await resolveSubjectPatientId(dataSource, assignment.ownerOrgId, {
      subjectPatientId: patch.subjectPatientId,
      subjectPatientSlug: patch.subjectPatientSlug,
    })
  }
  assertKnowledgeHasPatient(assignment.verificationPolicy, assignment.subjectPatientId)
  return dataSource.getRepository(WorkflowAssignment).save(assignment)
}

export async function listPublishedDefinitions(
  dataSource: DataSource,
): Promise<WorkflowDefinition[]> {
  const rows = await dataSource.getRepository(WorkflowDefinition).find({
    where: { status: 'published', isAssignable: true, deactivatedAt: IsNull() },
    order: { slug: 'ASC', version: 'DESC' },
  })
  return rows.filter((def) => isDefinitionAssignable(def))
}

export type AddAssignmentItemInput = {
  definitionSlug: string
  definitionVersion?: number
  sequence?: number
  isRequired?: boolean
  prerequisiteItemId?: number | null
}

export async function addAssignmentItem(
  dataSource: DataSource,
  assignment: WorkflowAssignment,
  input: AddAssignmentItemInput,
): Promise<WorkflowAssignmentItem> {
  if (assignment.status !== 'draft') {
    throw new Error('Assignment is not in draft state')
  }
  const version = input.definitionVersion ?? 1
  const def = await dataSource.getRepository(WorkflowDefinition).findOne({
    where: { slug: input.definitionSlug, version, status: 'published' },
  })
  if (def == null) {
    throw new Error(`Workflow definition not found: ${input.definitionSlug} v${version}`)
  }
  assertDefinitionAssignable(def)
  if (signatureQuestions(def.schema).length > 0) {
    assertSignaturePhi(def.schema, def.isPhi)
  }
  if (input.prerequisiteItemId != null) {
    const prereq = await dataSource.getRepository(WorkflowAssignmentItem).findOne({
      where: { id: input.prerequisiteItemId, workflowAssignmentId: assignment.id },
    })
    if (prereq == null) {
      throw new Error('Prerequisite item not found in this assignment')
    }
  }
  const existing = await dataSource.getRepository(WorkflowAssignmentItem).find({
    where: { workflowAssignmentId: assignment.id },
    order: { sequence: 'DESC' },
  })
  const nextSeq = existing.length > 0 ? existing[0]!.sequence + 1 : 0
  const item = dataSource.getRepository(WorkflowAssignmentItem).create({
    workflowAssignmentId: assignment.id,
    workflowDefinitionId: def.id,
    definitionVersion: def.version,
    sequence: input.sequence ?? nextSeq,
    isRequired: input.isRequired ?? true,
    prerequisiteItemId: input.prerequisiteItemId ?? null,
    status: 'pending',
    completedAt: null,
  })
  return dataSource.getRepository(WorkflowAssignmentItem).save(item)
}

export async function removeAssignmentItem(
  dataSource: DataSource,
  assignment: WorkflowAssignment,
  itemId: number,
): Promise<void> {
  if (assignment.status !== 'draft') {
    throw new Error('Assignment is not in draft state')
  }
  const itemRepo = dataSource.getRepository(WorkflowAssignmentItem)
  const item = await itemRepo.findOne({
    where: { id: itemId, workflowAssignmentId: assignment.id },
  })
  if (item == null) {
    throw new Error('Item not found')
  }
  const submitted = await dataSource.getRepository(WorkflowResponse).findOne({
    where: { workflowAssignmentItemId: item.id, status: 'submitted' },
  })
  if (submitted != null) {
    throw new Error('Cannot remove an item that has a submitted response')
  }
  const dependents = await itemRepo.find({
    where: { workflowAssignmentId: assignment.id, prerequisiteItemId: itemId },
  })
  if (dependents.length > 0) {
    throw new Error('Cannot remove item that is a prerequisite for other items')
  }
  await itemRepo.remove(item)
}

export async function completeAssignmentManually(
  dataSource: DataSource,
  assignment: WorkflowAssignment,
): Promise<WorkflowAssignment> {
  if (assignment.status === 'completed') {
    throw new Error('Assignment is already completed')
  }
  assignment.status = 'completed'
  assignment.completedAt = new Date()
  return dataSource.getRepository(WorkflowAssignment).save(assignment)
}
