import {
  ARROW_PATIENT_INTAKE_SLUG,
  DEFAULT_INTAKE_RENDER_TEMPLATES,
  generateSlug,
  resolveIntakeRenderTemplate,
  type IntakeDriftEventDto,
  type IntakeMappingVersionSummary,
  type IntakeRenderTemplateRegistry,
  type OrgIntakeAssignmentResponse,
  type ProposeIntakeAssignmentResponse,
  type UpsertIntakeAssignmentRequest,
} from '@quiver/types'
import { IsNull, type DataSource } from 'typeorm'
import { SunoClient } from '../../../cdr/adapters/suno/SunoClient'
import { parseSunoFormDetails } from '../../../cdr/adapters/suno/sunoIntakeParser'
import { getSunoApiBaseUrl } from '../../../config/env'
import { CdrIntakeDriftEvent } from '../../../entities/CdrIntakeDriftEvent'
import { CdrIntakeFormAssignment } from '../../../entities/CdrIntakeFormAssignment'
import { CdrIntakeMappingVersion } from '../../../entities/CdrIntakeMappingVersion'
import { CdrIntakeSyncState } from '../../../entities/CdrIntakeSyncState'
import type { Org } from '../../../entities/Org'
import { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import { WorkflowDefinition } from '../../../entities/WorkflowDefinition'
import type { EncryptedFieldService } from '../../crypto/EncryptedFieldService'
import { getOrgEhrBearerTokenPlaintext } from '../OrgEhrSecretStore'
import { proposeIntakeMapping } from './intakeMappingProposer'
import { validateIntakeMappingVersionWriteColumns } from './intakeSnapshotWriteSchemas'

export type IntakeAssignmentSunoClient = Pick<SunoClient, 'getIntakeFormDetails'>

export type OrgIntakeAssignmentServiceDeps = {
  readonly dataSource: DataSource
  readonly encryptedFields: EncryptedFieldService
  readonly renderTemplates?: IntakeRenderTemplateRegistry
  readonly createSunoClient?: (token: string) => IntakeAssignmentSunoClient
}

function toMappingSummary(row: CdrIntakeMappingVersion): IntakeMappingVersionSummary {
  return {
    slug: row.slug,
    versionNumber: row.versionNumber,
    definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
    definitionVersion: row.definitionVersion,
    sourceSchemaFingerprint: row.sourceSchemaFingerprint,
    headerRoles: row.headerRolesJson,
    conceptMappings: row.conceptMappingsJson,
    consentMappings: row.consentMappingsJson,
    sectionVerification: row.sectionVerificationJson,
    dssi11Mapping: row.dssi11MappingJson,
    createdAt: row.createdAt.toISOString(),
  }
}

function toDriftEventDto(
  row: CdrIntakeDriftEvent,
  versionById: ReadonlyMap<string, number>,
): IntakeDriftEventDto {
  return {
    slug: row.slug,
    mappingVersionNumber: versionById.get(row.mappingVersionId) ?? 1,
    submissionsCheckedCount: row.submissionsCheckedCount,
    driftedSubmissionsCount: row.driftedSubmissionsCount,
    unknownQuestionIds: row.unknownQuestionIdsJson,
    missingQuestionIds: row.missingQuestionIdsJson,
    changedOptionQuestionIds: row.changedOptionQuestionIdsJson,
    detectedAt: row.detectedAt.toISOString(),
  }
}

export async function getOrgIntakeAssignment(
  dataSource: DataSource,
  orgId: number,
): Promise<OrgIntakeAssignmentResponse> {
  const assignment = await dataSource.getRepository(CdrIntakeFormAssignment).findOne({
    where: { orgId, deletedAt: IsNull() },
  })
  if (assignment == null) {
    return {
      status: 'not_connected',
      assignment: null,
      activeMapping: null,
      mappingVersions: [],
      recentDriftEvents: [],
    }
  }

  const [versions, driftEvents, latestActiveDrift, syncState] = await Promise.all([
    dataSource.getRepository(CdrIntakeMappingVersion).find({
      where: { assignmentId: assignment.id, orgId },
      order: { versionNumber: 'DESC' },
    }),
    dataSource.getRepository(CdrIntakeDriftEvent).find({
      where: { assignmentId: assignment.id, orgId },
      order: { detectedAt: 'DESC' },
      take: 20,
    }),
    // Bob B2: status comes strictly from drift events tied to the active mapping version,
    // so a v1 import finishing after the operator saves v2 never marks v2 as drifted.
    assignment.activeMappingVersionId != null
      ? dataSource.getRepository(CdrIntakeDriftEvent).findOne({
          where: {
            assignmentId: assignment.id,
            orgId,
            mappingVersionId: assignment.activeMappingVersionId,
          },
          order: { detectedAt: 'DESC' },
        })
      : Promise.resolve(null),
    dataSource.getRepository(CdrIntakeSyncState).findOne({ where: { orgId } }),
  ])

  const versionById = new Map(versions.map((v) => [v.id, v.versionNumber]))
  const activeVersion =
    assignment.activeMappingVersionId != null
      ? versions.find((v) => v.id === assignment.activeMappingVersionId) ?? null
      : null

  return {
    status: latestActiveDrift != null ? 'drifted' : 'active',
    assignment: {
      slug: assignment.slug,
      sunoFormId: assignment.sunoFormId,
      sunoFormTitle: assignment.sunoFormTitle,
      activeMappingVersionNumber: activeVersion?.versionNumber ?? null,
      lastSyncedAt: syncState?.lastSyncedAt?.toISOString() ?? null,
      lastDriftDetectedAt: latestActiveDrift?.detectedAt.toISOString() ?? null,
      createdAt: assignment.createdAt.toISOString(),
      updatedAt: assignment.updatedAt.toISOString(),
    },
    activeMapping: activeVersion != null ? toMappingSummary(activeVersion) : null,
    mappingVersions: versions.map(toMappingSummary),
    recentDriftEvents: driftEvents.map((e) => toDriftEventDto(e, versionById)),
  }
}

export async function proposeOrgIntakeAssignment(
  deps: OrgIntakeAssignmentServiceDeps,
  input: { readonly org: Org; readonly sunoFormId: string },
): Promise<
  | { readonly kind: 'no_ehr_connection' }
  | { readonly kind: 'ok'; readonly body: ProposeIntakeAssignmentResponse }
> {
  const connection = await deps.dataSource.getRepository(OrgEhrConnection).findOne({
    where: { orgId: input.org.id },
  })
  if (connection?.bearerTokenCiphertext == null || connection.bearerTokenCiphertext.length === 0) {
    return { kind: 'no_ehr_connection' }
  }

  const token = await getOrgEhrBearerTokenPlaintext(
    deps.encryptedFields,
    input.org.slug,
    connection.bearerTokenCiphertext,
  )
  const client =
    deps.createSunoClient?.(token) ??
    new SunoClient({
      baseUrl: getSunoApiBaseUrl(),
      token,
    })

  const rawDetails = await client.getIntakeFormDetails(input.sunoFormId)
  const { details, fingerprint } = parseSunoFormDetails(rawDetails, input.sunoFormId)
  const proposed = proposeIntakeMapping(details)

  return {
    kind: 'ok',
    body: {
      sunoFormId: details.formId,
      sunoFormTitle: details.title,
      sourceSchemaFingerprint: fingerprint,
      questions: details.questions,
      proposedHeaderRoles: proposed.headerRoles,
      proposedConceptMappings: proposed.conceptMappings,
      proposedConsentMappings: proposed.consentMappings,
      proposedSectionVerification: proposed.sectionVerification,
      proposedDssi11Mapping: proposed.dssi11Mapping,
    },
  }
}

export type UpsertOrgIntakeAssignmentResult =
  | { readonly kind: 'invalid_definition'; readonly detail: string }
  | {
      readonly kind: 'ok'
      readonly assignmentId: string
      readonly assignmentSlug: string
      readonly mappingVersionNumber: number
      readonly body: OrgIntakeAssignmentResponse
    }

/**
 * Create/update a practice Suno intake form assignment and append a new
 * immutable mapping version.
 *
 * Enforces Bob item 6b: `definitionSlug` must be `arrow-patient-intake`,
 * matching a published non-assignable `workflow_definition` whose render
 * template resolves in `renderTemplates`.
 */
export async function upsertOrgIntakeAssignment(
  deps: OrgIntakeAssignmentServiceDeps,
  input: {
    readonly orgId: number
    readonly actorUserId: number
    readonly payload: UpsertIntakeAssignmentRequest
  },
): Promise<UpsertOrgIntakeAssignmentResult> {
  const { payload } = input
  if (payload.definitionSlug !== ARROW_PATIENT_INTAKE_SLUG) {
    return {
      kind: 'invalid_definition',
      detail: `Intake assignment definitionSlug must be '${ARROW_PATIENT_INTAKE_SLUG}'`,
    }
  }

  const renderTemplates = deps.renderTemplates ?? DEFAULT_INTAKE_RENDER_TEMPLATES
  const resolvedTemplate = resolveIntakeRenderTemplate(
    payload.definitionSlug,
    payload.definitionVersion,
    renderTemplates,
  )
  if (resolvedTemplate == null) {
    return {
      kind: 'invalid_definition',
      detail: `No render template is registered for ${payload.definitionSlug} v${payload.definitionVersion}`,
    }
  }

  const def = await deps.dataSource.getRepository(WorkflowDefinition).findOne({
    where: {
      slug: payload.definitionSlug,
      version: payload.definitionVersion,
      status: 'published',
    },
  })
  if (def == null) {
    return {
      kind: 'invalid_definition',
      detail: `Published workflow definition ${payload.definitionSlug} v${payload.definitionVersion} was not found`,
    }
  }

  const validatedCols = validateIntakeMappingVersionWriteColumns({
    sourceSchemaJson: payload.sourceSchema,
    headerRolesJson: payload.headerRoles,
    conceptMappingsJson: payload.conceptMappings,
    consentMappingsJson: payload.consentMappings,
    sectionVerificationJson: payload.sectionVerification,
    dssi11MappingJson: payload.dssi11Mapping,
  })

  const { assignmentId, assignmentSlug, versionNumber } = await deps.dataSource.transaction(
    async (manager) => {
      const assignRepo = manager.getRepository(CdrIntakeFormAssignment)
      const verRepo = manager.getRepository(CdrIntakeMappingVersion)

      let assignment = await assignRepo.findOne({
        where: { orgId: input.orgId, deletedAt: IsNull() },
      })

      if (assignment == null) {
        assignment = await assignRepo.save(
          assignRepo.create({
            slug: generateSlug(),
            orgId: input.orgId,
            sunoFormId: payload.sunoFormId,
            sunoFormTitle: payload.sunoFormTitle ?? payload.sourceSchema.title ?? null,
            activeMappingVersionId: null,
            createdByUserId: input.actorUserId,
            updatedByUserId: input.actorUserId,
            deletedAt: null,
          }),
        )
      } else {
        assignment.sunoFormId = payload.sunoFormId
        assignment.sunoFormTitle = payload.sunoFormTitle ?? payload.sourceSchema.title ?? null
        assignment.updatedByUserId = input.actorUserId
        await assignRepo.save(assignment)
      }

      const latest = await verRepo.findOne({
        where: { assignmentId: assignment.id },
        order: { versionNumber: 'DESC' },
        select: { id: true, versionNumber: true },
      })
      const nextVer = (latest?.versionNumber ?? 0) + 1

      const createdVersion = await verRepo.save(
        verRepo.create({
          slug: generateSlug(),
          assignmentId: assignment.id,
          orgId: input.orgId,
          versionNumber: nextVer,
          definitionSlug: payload.definitionSlug,
          definitionVersion: payload.definitionVersion,
          sourceSchemaFingerprint: payload.sourceSchemaFingerprint,
          ...validatedCols,
          createdByUserId: input.actorUserId,
        }),
      )

      await assignRepo.update(assignment.id, {
        activeMappingVersionId: createdVersion.id,
        updatedByUserId: input.actorUserId,
      })

      return {
        assignmentId: assignment.id,
        assignmentSlug: assignment.slug,
        versionNumber: nextVer,
      }
    },
  )

  const body = await getOrgIntakeAssignment(deps.dataSource, input.orgId)
  return {
    kind: 'ok',
    assignmentId,
    assignmentSlug,
    mappingVersionNumber: versionNumber,
    body,
  }
}

export async function deactivateOrgIntakeAssignment(
  dataSource: DataSource,
  input: { readonly orgId: number; readonly actorUserId: number; readonly now?: Date },
): Promise<{ readonly deactivated: boolean; readonly assignmentSlug: string | null }> {
  const now = input.now ?? new Date()
  const repo = dataSource.getRepository(CdrIntakeFormAssignment)
  const existing = await repo.findOne({
    where: { orgId: input.orgId, deletedAt: IsNull() },
  })
  if (existing == null) {
    return { deactivated: false, assignmentSlug: null }
  }
  await repo.update(existing.id, {
    deletedAt: now,
    updatedByUserId: input.actorUserId,
  })
  return { deactivated: true, assignmentSlug: existing.slug }
}
