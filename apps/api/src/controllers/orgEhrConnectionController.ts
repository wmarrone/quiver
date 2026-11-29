import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { Not } from 'typeorm'
import { z } from 'zod'
import type {
  CdrIngestionRunListResponse,
  OrgEhrInboundFilesResponse,
  OrgEhrConnectionImportBillingCsvResponse,
  OrgEhrConnectionImportNoahKbXmlResponse,
  OrgEhrConnectionImportPaymentsCsvResponse,
  OrgEhrConnectionResponse,
  OrgEhrConnectionSyncResponse,
  OrgEhrConnectionTestResponse,
} from '@quiver/types'
import {
  putBearerTokenSchema,
  patchAutoSyncSchema,
  patchPendingFullResyncSchema,
  patchPendingFileImportSchema,
  syncAppointmentsFromSchema,
  syncHarvestSchema,
  CDR_IMPORT_MECHANISM_BY_CODE,
  CDR_IMPORT_MECHANISM_BY_KEY,
  INCREMENTAL_HARVEST_KINDS,
} from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { SunoClient } from '../cdr/adapters/suno'
import { getEnvName, getSunoAppointmentBackfillEarliestEpoch } from '../config/env'
import { CdrIngestionRun } from '../entities/CdrIngestionRun'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import { isOperator } from '../services/authz/operatorAccess'
import { OrgEhrConnection } from '../entities/OrgEhrConnection'
import { sendIngestLaunchProblem } from './ingestLaunchProblem'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseBody } from '../util/zodBody'
import { requireSlugParam } from '../util/resourceSlug'
import { previewBearerToken } from '../services/crypto/bearerTokenPreview'
import { CdrHarvestService } from '../services/cdr/CdrHarvestService'
import {
  extractAppointmentWindows,
  extractKindErrors,
  extractNoahKbImport,
  extractPatientMeasurePatients,
  extractPatientMeasurePatientsOmitted,
  extractRunFatal,
} from '../services/cdr/ingestionRunSummary'
import {
  getOrgEhrBearerTokenPlaintext,
  putOrgEhrBearerTokenCiphertext,
} from '../services/cdr/OrgEhrSecretStore'
import {
  CiphertextCorruptError,
  FieldDecryptFailedError,
  type EncryptedFieldService,
} from '../services/crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'
import { isPracticeOrgTypeCode } from '@quiver/types'

import { CdrBillingCsvImportService } from '../services/cdr/CdrBillingCsvImportService'
import { CdrPaymentsCsvImportService } from '../services/cdr/CdrPaymentsCsvImportService'
import {
  CdrNoahKbExportImportService,
  NoahKbExportParseError,
} from '../services/cdr/CdrNoahKbExportImportService'
import { SunoLineItemsCsvParseError } from '../cdr/adapters/suno/sunoLineItemsCsvParser'
import { SunoPaymentsCsvParseError } from '../cdr/adapters/suno/sunoPaymentsCsvParser'
import { parseHarvestState } from '../services/cdr/harvestState'
import { isPatientCsvGateOpen } from '../services/cdr/ingestGraph'

const syncClinicalMeasuresBodySchema = z.object({
  write: z.boolean().optional(),
  confirm: z.string().optional(),
})
import {
  DECRYPT_TEST_ERROR,
  classifyPracticeBinding,
  formatMismatchError,
  formatProbeSummary,
  formatUnboundLastTestError,
  parseUnboundPracticeFromError,
  staffPatientWarning,
} from '../services/cdr/ehrConnectionTest'
import { toAutoSyncResponse } from '../services/cdr/autoSyncSchedule'
import { orgHasBillingFacts } from '../services/cdr/billingRemapGate'
import { loadOrgEhrPipeline } from '../services/cdr/sunoFeed/latestInboundFiles'
import {
  loadOrgInboundFiles,
  parseInboundFilesResponse,
} from '../services/cdr/sunoFeed/listOrgInboundFiles'
import {
  parseAppointmentRangeFromMoment,
  validateAppointmentRangeFromMoment,
} from '../services/cdr/appointmentHarvestWindows'

export type OrgEhrConnectionControllerDeps = {
  dataSource: DataSource
  encryptedFields: EncryptedFieldService
  platformSettings: PlatformSettingsService
}

function emptyCountsByKind() {
  return {
    clinic: 0,
    ehr_user: 0,
    appointment_type: 0,
    tag: 0,
    managed_care_plan: 0,
    referral_source: 0,
    patient: 0,
    patient_policy: 0,
    visit: 0,
    device: 0,
    noah_clinical: 0,
    invoice: 0,
    line_item: 0,
    payment: 0,
  }
}

function extractCountsSeenByKind(errorsSummary: Record<string, unknown> | null): {
  clinic: number
  ehr_user: number
  appointment_type: number
  tag: number
  managed_care_plan: number
  referral_source: number
  patient: number
  patient_policy: number
  visit: number
  device: number
  noah_clinical: number
  invoice: number
  line_item: number
  payment: number
} {
  const seen = errorsSummary?.records_seen_by_kind
  if (seen == null || typeof seen !== 'object') {
    return emptyCountsByKind()
  }
  const s = seen as Record<string, number>
  return {
    clinic: s.clinic ?? 0,
    ehr_user: s.ehr_user ?? 0,
    appointment_type: s.appointment_type ?? 0,
    tag: s.tag ?? 0,
    managed_care_plan: s.managed_care_plan ?? 0,
    referral_source: s.referral_source ?? 0,
    patient: s.patient ?? 0,
    patient_policy: s.patient_policy ?? 0,
    visit: s.visit ?? 0,
    device: s.device ?? 0,
    noah_clinical: s.noah_clinical ?? 0,
    invoice: s.invoice ?? 0,
    line_item: s.line_item ?? 0,
    payment: s.payment ?? 0,
  }
}

function importMechanismKeyForRun(run: CdrIngestionRun) {
  return CDR_IMPORT_MECHANISM_BY_CODE.get(run.importMechanism)?.key ?? 'api_harvest'
}

function extractCountsByKind(errorsSummary: Record<string, unknown> | null): {
  clinic: number
  ehr_user: number
  appointment_type: number
  tag: number
  managed_care_plan: number
  referral_source: number
  patient: number
  patient_policy: number
  visit: number
  device: number
  noah_clinical: number
  invoice: number
  line_item: number
  payment: number
} {
  const written = errorsSummary?.records_written_by_kind
  if (written == null || typeof written !== 'object') {
    return emptyCountsByKind()
  }
  const w = written as Record<string, number>
  return {
    clinic: w.clinic ?? 0,
    ehr_user: w.ehr_user ?? 0,
    appointment_type: w.appointment_type ?? 0,
    tag: w.tag ?? 0,
    managed_care_plan: w.managed_care_plan ?? 0,
    referral_source: w.referral_source ?? 0,
    patient: w.patient ?? 0,
    patient_policy: w.patient_policy ?? 0,
    visit: w.visit ?? 0,
    device: w.device ?? 0,
    noah_clinical: w.noah_clinical ?? 0,
    invoice: w.invoice ?? 0,
    line_item: w.line_item ?? 0,
    payment: w.payment ?? 0,
  }
}

function extractCountsCreatedByKind(errorsSummary: Record<string, unknown> | null) {
  const created = errorsSummary?.records_created_by_kind
  if (created == null || typeof created !== 'object') {
    return emptyCountsByKind()
  }
  const c = created as Record<string, number>
  return {
    clinic: c.clinic ?? 0,
    ehr_user: c.ehr_user ?? 0,
    appointment_type: c.appointment_type ?? 0,
    tag: c.tag ?? 0,
    managed_care_plan: c.managed_care_plan ?? 0,
    referral_source: c.referral_source ?? 0,
    patient: c.patient ?? 0,
    patient_policy: c.patient_policy ?? 0,
    visit: c.visit ?? 0,
    device: c.device ?? 0,
    noah_clinical: c.noah_clinical ?? 0,
    invoice: c.invoice ?? 0,
    line_item: c.line_item ?? 0,
    payment: c.payment ?? 0,
  }
}

function extractCountsUpdatedByKind(errorsSummary: Record<string, unknown> | null) {
  const updated = errorsSummary?.records_updated_by_kind
  if (updated == null || typeof updated !== 'object') {
    return emptyCountsByKind()
  }
  const u = updated as Record<string, number>
  return {
    clinic: u.clinic ?? 0,
    ehr_user: u.ehr_user ?? 0,
    appointment_type: u.appointment_type ?? 0,
    tag: u.tag ?? 0,
    managed_care_plan: u.managed_care_plan ?? 0,
    referral_source: u.referral_source ?? 0,
    patient: u.patient ?? 0,
    patient_policy: u.patient_policy ?? 0,
    visit: u.visit ?? 0,
    device: u.device ?? 0,
    noah_clinical: u.noah_clinical ?? 0,
    invoice: u.invoice ?? 0,
    line_item: u.line_item ?? 0,
    payment: u.payment ?? 0,
  }
}

function extractIncrementalHarvestState(
  harvestState: ReturnType<typeof parseHarvestState>,
): OrgEhrConnectionResponse['incrementalHarvestState'] {
  const out: NonNullable<OrgEhrConnectionResponse['incrementalHarvestState']> = {}
  for (const kind of INCREMENTAL_HARVEST_KINDS) {
    out[kind] = harvestState.incremental?.[kind]?.updatedThrough ?? null
  }
  return out
}

async function connectionToResponse(
  connection: OrgEhrConnection | null,
  lastRun: CdrIngestionRun | null,
  opts: {
    platformAutoSyncIntervalMinutes: number
    ingestRunning: boolean
    org?: { ehrPracticeId: string | null; ehrSystem: number | null }
    dataSource?: DataSource
  },
): Promise<OrgEhrConnectionResponse> {
  if (connection == null) {
    return {
      bearerTokenConfigured: false,
      bearerTokenPreview: null,
      bearerTokenRotatedAt: null,
      lastTest: null,
      lastSync: null,
      appointmentsHarvestState: null,
      patientMeasuresHarvestState: null,
      incrementalHarvestState: null,
      autoSync: null,
      ingestRunning: false,
      metadataHydratedAt: null,
      patientCsvImportedAt: null,
      pipeline: { files: [] },
    }
  }

  const parsedHarvestState = parseHarvestState(connection.harvestState)
  const harvest = parsedHarvestState.appointments
  const patientMeasures = parsedHarvestState.patientMeasures

  return {
    bearerTokenConfigured: true,
    bearerTokenPreview: connection.bearerTokenPreview,
    bearerTokenRotatedAt:
      connection.bearerTokenRotatedAt != null
        ? connection.bearerTokenRotatedAt.toISOString()
        : null,
    lastTest:
      connection.lastTestAt != null
        ? {
            at: connection.lastTestAt.toISOString(),
            status: (connection.lastTestStatus ?? 'unknown') as
              | 'success'
              | 'failed'
              | 'unbound'
              | 'unknown',
            ...(connection.lastTestError != null ? { error: connection.lastTestError } : {}),
            ...(connection.lastTestStatus === 'unbound'
              ? (() => {
                  const practice = parseUnboundPracticeFromError(connection.lastTestError)
                  return practice != null ? { practice } : {}
                })()
              : {}),
          }
        : null,
    lastSync:
      connection.lastSyncAt != null
        ? {
            at: connection.lastSyncAt.toISOString(),
            status: connection.lastSyncStatus ?? 'unknown',
            runSlug: lastRun?.slug ?? null,
            countsByKind: extractCountsByKind(lastRun?.errorsSummary ?? null),
          }
        : null,
    appointmentsHarvestState: {
      forwardThroughMoment: harvest?.forwardThroughMoment ?? null,
      backfillFromMoment: harvest?.backfillFromMoment ?? null,
      backfillCompletedAt: harvest?.backfillCompletedAt ?? null,
      earliestBackfillEpoch: getSunoAppointmentBackfillEarliestEpoch().toISOString(),
    },
    patientMeasuresHarvestState: {
      nextPatientId: patientMeasures?.nextPatientId ?? null,
      fullPassCompletedAt: patientMeasures?.fullPassCompletedAt ?? null,
    },
    incrementalHarvestState: extractIncrementalHarvestState(parsedHarvestState),
    autoSync: toAutoSyncResponse(connection, opts.platformAutoSyncIntervalMinutes),
    ingestRunning: opts.ingestRunning,
    metadataHydratedAt:
      connection.metadataHydratedAt != null ? connection.metadataHydratedAt.toISOString() : null,
    patientCsvImportedAt:
      connection.patientCsvImportedAt != null
        ? connection.patientCsvImportedAt.toISOString()
        : null,
    pipeline:
      opts.dataSource != null
        ? await loadOrgEhrPipeline(opts.dataSource, opts.org, {
            patientCsvImportedAt: connection.patientCsvImportedAt,
            billingIdsRemappedAt: connection.billingIdsRemappedAt,
            hasBillingFacts: await orgHasBillingFacts(opts.dataSource, connection.orgId),
          })
        : { files: [] },
  }
}

export function createOrgEhrConnectionController(deps: OrgEhrConnectionControllerDeps): {
  get: RequestHandler
  put: RequestHandler
  patchAutoSync: RequestHandler
  patchPendingFullResync: RequestHandler
  patchPendingFileImport: RequestHandler
  remove: RequestHandler
  test: RequestHandler
  hydrateMetadata: RequestHandler
  sync: RequestHandler
  syncAppointments: RequestHandler
  syncClinicalMeasures: RequestHandler
  importBillingCsv: RequestHandler
  importPaymentsCsv: RequestHandler
  importNoahKbXml: RequestHandler
  listRuns: RequestHandler
  listInboundFiles: RequestHandler
} {
  const harvestService = new CdrHarvestService(deps)
  const billingImportService = new CdrBillingCsvImportService(deps)
  const paymentsImportService = new CdrPaymentsCsvImportService(deps)
  const noahKbImportService = new CdrNoahKbExportImportService(deps)

  async function loadOrgBySlug(slug: string): Promise<Org | null> {
    return deps.dataSource.getRepository(Org).findOne({ where: { slug } })
  }

  async function loadConnection(orgId: number): Promise<{
    connection: OrgEhrConnection | null
    lastRun: CdrIngestionRun | null
  }> {
    const connection = await deps.dataSource
      .getRepository(OrgEhrConnection)
      .findOne({ where: { orgId } })
    let lastRun: CdrIngestionRun | null = null
    if (connection?.lastSyncRunId != null) {
      lastRun = await deps.dataSource.getRepository(CdrIngestionRun).findOne({
        where: { id: connection.lastSyncRunId },
      })
    }
    return { connection, lastRun }
  }

  async function responseOpts(orgId: number | null): Promise<{
    platformAutoSyncIntervalMinutes: number
    ingestRunning: boolean
  }> {
    const platformAutoSyncIntervalMinutes = await deps.platformSettings.getAutoSyncIntervalMinutes()
    if (orgId == null) {
      return { platformAutoSyncIntervalMinutes, ingestRunning: false }
    }
    const runningCount = await deps.dataSource.getRepository(CdrIngestionRun).count({
      where: { orgId, status: 'running' },
    })
    return { platformAutoSyncIntervalMinutes, ingestRunning: runningCount > 0 }
  }

  return {
    get: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const { connection, lastRun } = await loadConnection(org.id)
      res.json(
        await connectionToResponse(connection, lastRun, {
          ...(await responseOpts(org.id)),
          org,
          dataSource: deps.dataSource,
        }),
      )
    },

    put: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const body = parseBody(req.body, putBearerTokenSchema)
      if (!body.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', body.message)
        return
      }

      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      if (!isPracticeOrgTypeCode(org.type) || org.ehrSystem == null) {
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.badRequest,
          'Invalid org',
          'EHR connection requires a practice org with ehrSystem configured.',
        )
        return
      }

      const preview = previewBearerToken(body.value.bearerToken)
      let ciphertext: string
      try {
        ciphertext = await putOrgEhrBearerTokenCiphertext(
          deps.encryptedFields,
          org.slug,
          body.value.bearerToken,
        )
      } catch {
        sendProblem(
          res,
          502,
          PROBLEM_TYPES.upstreamError,
          'Secret unavailable',
          'Could not encrypt the bearer token. Try again.',
        )
        return
      }

      const repo = deps.dataSource.getRepository(OrgEhrConnection)
      let connection = await repo.findOne({ where: { orgId: org.id } })
      const now = new Date()
      if (connection == null) {
        connection = repo.create({
          orgId: org.id,
          bearerTokenCiphertext: ciphertext,
          bearerTokenPreview: preview,
          bearerTokenRotatedAt: now,
          lastTestAt: null,
          lastTestStatus: null,
          lastTestError: null,
        })
      } else {
        connection.bearerTokenCiphertext = ciphertext
        connection.bearerTokenPreview = preview
        connection.bearerTokenRotatedAt = now
        // Rotating the token invalidates the last successful test.
        connection.lastTestAt = null
        connection.lastTestStatus = null
        connection.lastTestError = null
      }
      await repo.save(connection)

      if (req.audit != null) {
        await req.audit.log({
          action: CDR_AUDIT_ACTIONS.orgEhrConnection.upserted,
          resourceType: 'org_ehr_connection',
          resourceId: connection.id,
          details: { bearerTokenPreview: preview, orgSlug: org.slug },
        })
      }

      const { lastRun } = await loadConnection(org.id)
      res.json(
        await connectionToResponse(connection, lastRun, {
          ...(await responseOpts(org.id)),
          org,
          dataSource: deps.dataSource,
        }),
      )
    },

    patchAutoSync: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const body = parseBody(req.body, patchAutoSyncSchema)
      if (!body.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', body.message)
        return
      }

      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }

      const { connection, lastRun } = await loadConnection(org.id)
      if (connection == null) {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'EHR connection not configured')
        return
      }

      // Only an off → on transition is "enabling". Re-sending `enabled: true` on an
      // already-enabled connection is an interval edit: it must not require a fresh
      // test, and it must not silently clear a consecutive-failure pause.
      const enabling = body.value.enabled && !connection.autoSyncEnabled
      if (enabling && connection.lastTestStatus !== 'success') {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Test connection required',
          'Enable auto-sync only after a successful Test connection.',
        )
        return
      }

      const before = {
        enabled: connection.autoSyncEnabled,
        intervalMinutes: connection.autoSyncIntervalMinutes,
        pausedAt: connection.autoSyncPausedAt?.toISOString() ?? null,
      }

      connection.autoSyncEnabled = body.value.enabled
      if (body.value.intervalMinutes !== undefined) {
        connection.autoSyncIntervalMinutes = body.value.intervalMinutes
      }
      if (enabling) {
        connection.autoSyncPausedAt = null
        connection.autoSyncPauseReason = null
        connection.scheduledFailureStreak = 0
      }
      await deps.dataSource.getRepository(OrgEhrConnection).save(connection)

      if (req.audit != null) {
        await req.audit.log({
          action: CDR_AUDIT_ACTIONS.orgEhrConnection.autoSyncUpdated,
          resourceType: 'org_ehr_connection',
          resourceId: connection.id,
          details: {
            orgSlug: org.slug,
            before,
            after: {
              enabled: connection.autoSyncEnabled,
              intervalMinutes: connection.autoSyncIntervalMinutes,
              pausedAt: connection.autoSyncPausedAt?.toISOString() ?? null,
            },
          },
        })
      }

      res.json(
        await connectionToResponse(connection, lastRun, {
          ...(await responseOpts(org.id)),
          org,
          dataSource: deps.dataSource,
        }),
      )
    },

    patchPendingFullResync: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const body = parseBody(req.body, patchPendingFullResyncSchema)
      if (!body.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', body.message)
        return
      }

      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }

      const { connection, lastRun } = await loadConnection(org.id)
      if (connection == null) {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'EHR connection not configured')
        return
      }

      if (body.value.pendingFullResync) {
        if (!connection.autoSyncEnabled) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Auto-sync required',
            'Queue a full resync only when scheduled incremental sync is enabled.',
          )
          return
        }
        if (connection.autoSyncPausedAt != null) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Auto-sync is paused',
            'Clear the auto-sync pause before queueing a full resync.',
          )
          return
        }
        if (connection.lastTestStatus !== 'success') {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Test connection required',
            'Queue a full resync only after a successful Test connection.',
          )
          return
        }
      }

      const before = connection.pendingFullResyncAt?.toISOString() ?? null
      connection.pendingFullResyncAt = body.value.pendingFullResync ? new Date() : null
      await deps.dataSource.getRepository(OrgEhrConnection).update(connection.id, {
        pendingFullResyncAt: connection.pendingFullResyncAt,
      })

      if (req.audit != null) {
        await req.audit.log({
          action: body.value.pendingFullResync
            ? CDR_AUDIT_ACTIONS.orgEhrConnection.fullResyncQueued
            : CDR_AUDIT_ACTIONS.orgEhrConnection.fullResyncCancelled,
          resourceType: 'org_ehr_connection',
          resourceId: connection.id,
          details: {
            orgSlug: org.slug,
            before,
            after: connection.pendingFullResyncAt?.toISOString() ?? null,
          },
        })
      }

      res.json(
        await connectionToResponse(connection, lastRun, {
          ...(await responseOpts(org.id)),
          org,
          dataSource: deps.dataSource,
        }),
      )
    },

    patchPendingFileImport: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const body = parseBody(req.body, patchPendingFileImportSchema)
      if (!body.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', body.message)
        return
      }

      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }

      const { connection, lastRun } = await loadConnection(org.id)
      if (connection == null) {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'EHR connection not configured')
        return
      }

      if (body.value.pendingFileImport) {
        if (!connection.autoSyncEnabled) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Auto-sync required',
            'Queue a file import only when scheduled incremental sync is enabled.',
          )
          return
        }
        if (connection.autoSyncPausedAt != null) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Auto-sync is paused',
            'Clear the auto-sync pause before queueing a file import.',
          )
          return
        }
        if (connection.lastTestStatus !== 'success') {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Test connection required',
            'Queue a file import only after a successful Test connection.',
          )
          return
        }
      }

      const before = connection.pendingFileImportAt?.toISOString() ?? null
      connection.pendingFileImportAt = body.value.pendingFileImport ? new Date() : null
      await deps.dataSource.getRepository(OrgEhrConnection).update(connection.id, {
        pendingFileImportAt: connection.pendingFileImportAt,
      })

      if (req.audit != null) {
        await req.audit.log({
          action: body.value.pendingFileImport
            ? CDR_AUDIT_ACTIONS.orgEhrConnection.fileImportQueued
            : CDR_AUDIT_ACTIONS.orgEhrConnection.fileImportCancelled,
          resourceType: 'org_ehr_connection',
          resourceId: connection.id,
          details: {
            orgSlug: org.slug,
            before,
            after: connection.pendingFileImportAt?.toISOString() ?? null,
          },
        })
      }

      res.json(
        await connectionToResponse(connection, lastRun, {
          ...(await responseOpts(org.id)),
          org,
          dataSource: deps.dataSource,
        }),
      )
    },

    remove: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const connection = await deps.dataSource
        .getRepository(OrgEhrConnection)
        .findOne({ where: { orgId: org.id } })
      if (connection == null) {
        res.status(204).end()
        return
      }
      // The ciphertext is a column, so it is removed with the row. No second
      // store to clean up and no orphan left behind.
      await deps.dataSource.getRepository(OrgEhrConnection).remove(connection)

      if (req.audit != null) {
        await req.audit.log({
          action: CDR_AUDIT_ACTIONS.orgEhrConnection.deleted,
          resourceType: 'org_ehr_connection',
          resourceId: connection.id,
          details: { orgSlug: org.slug },
        })
      }
      res.status(204).end()
    },

    test: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const connection = await deps.dataSource
        .getRepository(OrgEhrConnection)
        .findOne({ where: { orgId: org.id } })
      if (connection == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'EHR connection not configured')
        return
      }

      const repo = deps.dataSource.getRepository(OrgEhrConnection)
      const failTest = async (message: string, auditDetails: Record<string, unknown>) => {
        await repo.update(connection.id, {
          lastTestAt: new Date(),
          lastTestStatus: 'failed',
          lastTestError: message,
        })
        if (req.audit != null) {
          await req.audit.log({
            action: CDR_AUDIT_ACTIONS.orgEhrConnection.testFailed,
            resourceType: 'org_ehr_connection',
            resourceId: connection.id,
            details: { orgSlug: org.slug, ...auditDetails, error: message },
          })
        }
        sendProblem(res, 502, PROBLEM_TYPES.upstreamError, 'Connection test failed', message)
      }

      let token: string
      try {
        token = await getOrgEhrBearerTokenPlaintext(
          deps.encryptedFields,
          org.slug,
          connection.bearerTokenCiphertext,
        )
      } catch (e) {
        if (!(e instanceof FieldDecryptFailedError || e instanceof CiphertextCorruptError)) {
          throw e
        }
        await failTest(DECRYPT_TEST_ERROR, {})
        return
      }

      try {
        const opts = await deps.platformSettings.getSunoClientOptions()
        const client = new SunoClient({
          baseUrl: opts.baseUrl,
          token,
          maxRetries: 0,
          maxRateLimitRetries: 0,
          pageDelayMs: 0,
        })
        const result = await client.probeConnection()
        const now = new Date()

        if (!result.probes.clinic.ok || result.practice == null) {
          await failTest(formatProbeSummary(result.probes), { probes: result.probes })
          return
        }

        const binding = classifyPracticeBinding(result.practice.id, org.ehrPracticeId)
        if (binding === 'mismatch') {
          await failTest(formatMismatchError(result.practice, org.ehrPracticeId!, result.probes), {
            probes: result.probes,
            practiceMismatch: true,
            practiceId: result.practice.id,
            expectedPracticeId: org.ehrPracticeId!.trim(),
          })
          return
        }

        const warning = staffPatientWarning(result.probes)
        if (binding === 'unbound') {
          await repo.update(connection.id, {
            lastTestAt: now,
            lastTestStatus: 'unbound',
            lastTestError: formatUnboundLastTestError(result.practice),
          })
          if (req.audit != null) {
            await req.audit.log({
              action: CDR_AUDIT_ACTIONS.orgEhrConnection.testSucceeded,
              resourceType: 'org_ehr_connection',
              resourceId: connection.id,
              details: {
                orgSlug: org.slug,
                practiceId: result.practice.id,
                unbound: true,
                probes: result.probes,
              },
            })
          }
          const payload: OrgEhrConnectionTestResponse = {
            status: 'unbound',
            practice: result.practice,
            probes: result.probes,
          }
          res.json(payload)
          return
        }

        const clearsFailurePause = connection.autoSyncPauseReason === 'consecutive_failures'
        await repo.update(connection.id, {
          lastTestAt: now,
          lastTestStatus: 'success',
          lastTestError: warning,
          ...(clearsFailurePause
            ? { autoSyncPausedAt: null, autoSyncPauseReason: null, scheduledFailureStreak: 0 }
            : {}),
        })
        if (req.audit != null) {
          await req.audit.log({
            action: CDR_AUDIT_ACTIONS.orgEhrConnection.testSucceeded,
            resourceType: 'org_ehr_connection',
            resourceId: connection.id,
            details: { orgSlug: org.slug, practiceId: result.practice.id, probes: result.probes },
          })
        }
        const payload: OrgEhrConnectionTestResponse = {
          status: 'success',
          practice: result.practice,
          probes: result.probes,
        }
        res.json(payload)
      } catch (e) {
        if (res.headersSent) return
        const message = e instanceof Error ? e.message : String(e)
        await failTest(message, {})
      }
    },

    hydrateMetadata: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const connection = await deps.dataSource
        .getRepository(OrgEhrConnection)
        .findOne({ where: { orgId: org.id } })
      if (connection == null) {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'EHR connection not configured')
        return
      }

      try {
        const { runSlug } = await harvestService.runHarvest(org.id, req.principal?.userId ?? null, {
          mode: 'full',
          profile: 'metadata',
          sourceRef: 'suno-metadata-hydrate',
        })
        if (req.audit != null) {
          await req.audit.log({
            action: CDR_AUDIT_ACTIONS.orgEhrConnection.syncStarted,
            resourceType: 'org_ehr_connection',
            resourceId: connection.id,
            details: {
              orgSlug: org.slug,
              mode: 'full',
              profile: 'metadata',
              runSlug,
            },
          })
        }
        const payload: OrgEhrConnectionSyncResponse = { runSlug }
        res.status(202).json(payload)
      } catch (e) {
        sendIngestLaunchProblem(res, e, 'Hydrate metadata failed')
      }
    },

    sync: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const connection = await deps.dataSource
        .getRepository(OrgEhrConnection)
        .findOne({ where: { orgId: org.id } })
      if (connection == null) {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'EHR connection not configured')
        return
      }

      try {
        const parsed = parseBody(req.body, syncHarvestSchema)
        if (!parsed.ok) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
          return
        }
        const mode = parsed.value.mode ?? 'incremental'
        if (mode === 'incremental' && !isPatientCsvGateOpen(connection.patientCsvImportedAt)) {
          sendProblem(
            res,
            422,
            PROBLEM_TYPES.validationFailed,
            'Patient CSV has not been imported yet. Use Import pending files now.',
          )
          return
        }
        if (mode === 'incremental' && connection.pendingFileImportAt != null) {
          sendProblem(
            res,
            422,
            PROBLEM_TYPES.validationFailed,
            'File import is queued. Wait for pending practice files to finish, or cancel the queue.',
          )
          return
        }
        const { runSlug } = await harvestService.runHarvest(org.id, req.principal?.userId ?? null, {
          mode,
        })
        if (req.audit != null) {
          await req.audit.log({
            action: CDR_AUDIT_ACTIONS.orgEhrConnection.syncStarted,
            resourceType: 'org_ehr_connection',
            resourceId: connection.id,
            details: {
              orgSlug: org.slug,
              mode,
              profile: 'default',
              runSlug,
            },
          })
        }
        const payload: OrgEhrConnectionSyncResponse = { runSlug }
        res.status(202).json(payload)
      } catch (e) {
        sendIngestLaunchProblem(res, e, 'Sync failed')
      }
    },

    syncAppointments: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const connection = await deps.dataSource
        .getRepository(OrgEhrConnection)
        .findOne({ where: { orgId: org.id } })
      if (connection == null) {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'EHR connection not configured')
        return
      }

      const parsed = parseBody(req.body, syncAppointmentsFromSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const now = new Date()
      const fromMoment = parseAppointmentRangeFromMoment(parsed.value.fromMoment)
      const validationError = validateAppointmentRangeFromMoment(fromMoment, now)
      if (validationError != null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, validationError)
        return
      }

      try {
        const { runSlug } = await harvestService.runAppointmentBackfill(
          org.id,
          fromMoment,
          req.principal?.userId ?? null,
        )
        if (req.audit != null) {
          await req.audit.log({
            action: CDR_AUDIT_ACTIONS.orgEhrConnection.syncStarted,
            resourceType: 'org_ehr_connection',
            resourceId: connection.id,
            details: {
              orgSlug: org.slug,
              mode: 'appointments_backfill',
              profile: 'appointments',
              fromMoment: fromMoment.toISOString(),
              runSlug,
            },
          })
        }
        const payload: OrgEhrConnectionSyncResponse = { runSlug }
        res.status(202).json(payload)
      } catch (e) {
        sendIngestLaunchProblem(res, e, 'Appointment sync failed')
      }
    },

    syncClinicalMeasures: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const connection = await deps.dataSource
        .getRepository(OrgEhrConnection)
        .findOne({ where: { orgId: org.id } })
      if (connection == null) {
        sendProblem(res, 409, PROBLEM_TYPES.conflict, 'EHR connection not configured')
        return
      }
      if (!isPatientCsvGateOpen(connection.patientCsvImportedAt)) {
        sendProblem(res, 422, PROBLEM_TYPES.validationFailed, 'Patient CSV has not been imported')
        return
      }

      const principal = req.principal
      if (principal == null || !isOperator(principal)) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Operator access required',
          'This action requires a platform operator.',
        )
        return
      }

      const user = await deps.dataSource.getRepository(User).findOne({
        where: { id: principal.userId },
      })
      if (user == null || user.deactivatedAt != null || user.slug.trim().length === 0) {
        sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Operator access required')
        return
      }

      const parsed = parseBody(req.body, syncClinicalMeasuresBodySchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const write = parsed.value.write === true
      if (write && getEnvName() === 'prod' && parsed.value.confirm !== org.slug) {
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.validationFailed,
          'Type the organization slug to confirm a production write',
        )
        return
      }

      try {
        const { runSlug } = await harvestService.runClinicalMeasuresBackfill(
          org.id,
          principal.userId,
          {
            dryRun: !write,
            operatorSlug: user.slug,
            uiConfirmed: write,
          },
        )
        if (req.audit != null) {
          await req.audit.log(
            {
              action: CDR_AUDIT_ACTIONS.clinicalMeasuresBackfill.started,
              resourceType: 'org_ehr_connection',
              resourceId: connection.id,
              details: {
                orgId: org.id,
                connectionId: connection.id,
                dryRun: !write,
                runSlug,
                operatorSlug: user.slug,
              },
            },
            principal,
          )
        }
        const payload: OrgEhrConnectionSyncResponse = { runSlug }
        res.status(202).json(payload)
      } catch (e) {
        sendIngestLaunchProblem(res, e, 'Clinical measures sync failed')
      }
    },

    importBillingCsv: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      if (!isPracticeOrgTypeCode(org.type) || org.ehrSystem == null) {
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.badRequest,
          'Invalid org',
          'Billing CSV import requires a practice org with ehrSystem configured.',
        )
        return
      }

      const csvText = typeof req.body === 'string' ? req.body : ''
      if (csvText.trim().length === 0) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'CSV body is required')
        return
      }

      const fileNameHeader = req.header('x-import-filename')
      const fileName =
        fileNameHeader != null && fileNameHeader.trim().length > 0
          ? fileNameHeader.trim()
          : 'billing-import.csv'

      try {
        const { runSlug } = await billingImportService.runBillingCsvImport({
          orgId: org.id,
          actorUserId: req.principal?.userId ?? null,
          fileName,
          csvText,
        })
        const payload: OrgEhrConnectionImportBillingCsvResponse = { runSlug }
        res.status(202).json(payload)
      } catch (e) {
        if (e instanceof SunoLineItemsCsvParseError) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid CSV', e.message)
          return
        }
        sendIngestLaunchProblem(res, e, 'Billing CSV import failed')
      }
    },

    importPaymentsCsv: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      if (!isPracticeOrgTypeCode(org.type) || org.ehrSystem == null) {
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.badRequest,
          'Invalid org',
          'Payments CSV import requires a practice org with ehrSystem configured.',
        )
        return
      }

      const csvText = typeof req.body === 'string' ? req.body : ''
      if (csvText.trim().length === 0) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'CSV body is required')
        return
      }

      const fileNameHeader = req.header('x-import-filename')
      const fileName =
        fileNameHeader != null && fileNameHeader.trim().length > 0
          ? fileNameHeader.trim()
          : 'payments-import.csv'

      try {
        const { runSlug } = await paymentsImportService.runPaymentsCsvImport({
          orgId: org.id,
          actorUserId: req.principal?.userId ?? null,
          fileName,
          csvText,
        })
        const payload: OrgEhrConnectionImportPaymentsCsvResponse = { runSlug }
        res.status(202).json(payload)
      } catch (e) {
        if (e instanceof SunoPaymentsCsvParseError) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid CSV', e.message)
          return
        }
        sendIngestLaunchProblem(res, e, 'Payments CSV import failed')
      }
    },

    importNoahKbXml: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      if (!isPracticeOrgTypeCode(org.type) || org.ehrSystem == null) {
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.badRequest,
          'Invalid org',
          'NOAH KB import requires a practice org with ehrSystem configured.',
        )
        return
      }

      const xmlText = typeof req.body === 'string' ? req.body : ''
      if (xmlText.trim().length === 0) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'XML body is required')
        return
      }

      const fileNameHeader = req.header('x-import-filename')
      const fileName =
        fileNameHeader != null && fileNameHeader.trim().length > 0
          ? fileNameHeader.trim()
          : 'noah-kb-export.xml'

      try {
        const { runSlug } = await noahKbImportService.runNoahKbExportImport({
          orgId: org.id,
          actorUserId: req.principal?.userId ?? null,
          fileName,
          xmlText,
        })
        const payload: OrgEhrConnectionImportNoahKbXmlResponse = { runSlug }
        res.status(202).json(payload)
      } catch (e) {
        if (e instanceof NoahKbExportParseError) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid NOAH KB XML', e.message)
          return
        }
        sendIngestLaunchProblem(res, e, 'NOAH KB import failed')
      }
    },

    listRuns: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const limit = Math.min(parseInt(String(req.query.limit ?? '20'), 10) || 20, 100)
      const mergeCode = CDR_IMPORT_MECHANISM_BY_KEY.get('location_merge')!.code
      const runs = await deps.dataSource.getRepository(CdrIngestionRun).find({
        where: { orgId: org.id, importMechanism: Not(mergeCode) },
        order: { startedAt: 'DESC' },
        take: limit,
      })
      const payload: CdrIngestionRunListResponse = {
        items: runs.map((run) => ({
          slug: run.slug,
          status: run.status,
          startedAt: run.startedAt.toISOString(),
          finishedAt: run.finishedAt != null ? run.finishedAt.toISOString() : null,
          recordsSeen: run.recordsSeen,
          recordsWritten: run.recordsWritten,
          recordsSkipped: run.recordsSkipped,
          importMechanismKey: importMechanismKeyForRun(run),
          sourceRef: run.sourceRef,
          countsByKind: extractCountsByKind(run.errorsSummary),
          countsSeenByKind: extractCountsSeenByKind(run.errorsSummary),
          countsCreatedByKind: extractCountsCreatedByKind(run.errorsSummary),
          countsUpdatedByKind: extractCountsUpdatedByKind(run.errorsSummary),
          kindErrors: extractKindErrors(run.errorsSummary),
          appointmentWindows: extractAppointmentWindows(run.errorsSummary),
          patientMeasurePatients: extractPatientMeasurePatients(run.errorsSummary),
          ...(extractPatientMeasurePatientsOmitted(run.errorsSummary) > 0
            ? {
                patientMeasurePatientsOmitted: extractPatientMeasurePatientsOmitted(
                  run.errorsSummary,
                ),
              }
            : {}),
          noahKbImport: extractNoahKbImport(run.errorsSummary),
          fatal: extractRunFatal(run.errorsSummary),
        })),
      }
      res.json(payload)
    },

    listInboundFiles: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slug == null) return
      const org = await loadOrgBySlug(slug)
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const { connection } = await loadConnection(org.id)
      const hasBillingFacts =
        connection != null ? await orgHasBillingFacts(deps.dataSource, connection.orgId) : false
      const raw: OrgEhrInboundFilesResponse = await loadOrgInboundFiles(deps.dataSource, org, {
        patientCsvImportedAt: connection?.patientCsvImportedAt ?? null,
        billingIdsRemappedAt: connection?.billingIdsRemappedAt ?? null,
        hasBillingFacts,
      })
      let parsed: OrgEhrInboundFilesResponse
      try {
        parsed = parseInboundFilesResponse(raw)
      } catch (err) {
        console.error('[org-ehr-inbound-files] schema drift', {
          message: err instanceof Error ? err.message : 'parse failed',
        })
        sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Inbound file list failed validation')
        return
      }
      if (req.audit != null && req.principal != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.inboundFile.list,
            resourceType: 'cdr_inbound_file',
            resourceId: 0,
            details: {
              orgSlug: org.slug,
              practiceId: org.ehrPracticeId,
              upcomingSlugs: parsed.files
                .filter((f) => f.importStatus !== 'consumed' && f.importStatus !== 'gap')
                .map((f) => f.slug),
              count: parsed.files.length,
              upcomingCount: parsed.files.filter(
                (f) => f.importStatus !== 'consumed' && f.importStatus !== 'gap',
              ).length,
              consumedCount: parsed.files.filter((f) => f.importStatus === 'consumed').length,
              gapCount: parsed.files.filter((f) => f.importStatus === 'gap').length,
              truncated: parsed.truncated,
              listedCount: parsed.listedCount,
            },
          },
          req.principal,
        )
      }
      res.json(parsed)
    },
  }
}
