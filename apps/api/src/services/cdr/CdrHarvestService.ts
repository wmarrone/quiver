import type { DataSource, EntityTarget, ObjectLiteral } from 'typeorm'
import { IsNull } from 'typeorm'
import type { AppointmentWindowResult, HarvestState, IncrementalHarvestKind } from '@quiver/types'
import {
  CDR_IMPORT_MECHANISM_BY_KEY,
  INCREMENTAL_HARVEST_KINDS,
  emptyParseRejectedCounts,
  type NoahParseRejectionReason,
} from '@quiver/types'
import {
  SunoClient,
  hashSunoAppointmentTypeV1Payload,
  hashSunoAppointmentV1Payload,
  hashSunoDeviceV1Payload,
  hashSunoClinicV1Payload,
  hashSunoEhrUserV1Payload,
  hashSunoInsurancePolicyV1Payload,
  hashSunoManagedCarePlanV1Payload,
  hashSunoPatientV1Payload,
  hashSunoReferralSourceV1Payload,
  hashSunoSaleItemV1Payload,
  hashSunoTagV1Payload,
  isRecord,
  projectCdrAppointmentTypeFromSunoV1,
  projectCdrEhrUserFromSunoV1,
  projectCdrManagedCarePlanFromSunoV1,
  projectCdrReferralSourceFromSunoV1,
  projectCdrTagFromSunoV1,
  projectLocationFromSunoClinicV1,
  extractSunoAppointmentClinicEhrId,
  extractSunoAppointmentPatientEhrId,
  extractSunoAppointmentProviderEhrId,
  extractSunoAppointmentTypeEhrId,
  extractSunoPolicyPatientEhrId,
  projectCdrPatientFromSunoV1,
  projectCdrPatientPolicyFromSunoInsuranceV1,
  projectCdrVisitFromSunoAppointmentV1,
  projectCdrPatientDeviceFromSunoV1,
  buildSunoDeviceSlimCapture,
  extractSunoDevicePatientEhrId,
  projectCdrLineItemFromSunoSaleItemV1,
  sunoSaleIdToInvoiceEhrId,
  type SunoClinicProjection,
} from '../../cdr/adapters/suno'
import { CdrAppointmentType } from '../../entities/CdrAppointmentType'
import { CdrEhrUser } from '../../entities/CdrEhrUser'
import { CdrManagedCarePlan } from '../../entities/CdrManagedCarePlan'
import { CdrReferralSource } from '../../entities/CdrReferralSource'
import { CdrTag } from '../../entities/CdrTag'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { visitAnchorDateForRow } from './visitAnchorDate'
import { Location } from '../../entities/Location'
import { LocationEhrLink } from '../../entities/LocationEhrLink'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientDevice } from '../../entities/CdrPatientDevice'
import { CdrPatientPolicy } from '../../entities/CdrPatientPolicy'
import { CdrVisit } from '../../entities/CdrVisit'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import {
  getSunoAppointmentBackfillEarliestEpoch,
  getSunoNoahPatientBatchSize,
} from '../../config/env'
import { assertOrgEligibleForCdrWrite } from '../cdrAccess'
import { getOrgEhrBearerTokenPlaintext } from './OrgEhrSecretStore'
import { upsertCdrSourceCapture } from './CdrCaptureUpsert'
import { syncOrgIntakeSubmissions } from './intake/CdrIntakeImportService'
import { stripDeviceCsvOwnedKeys } from './sunoFeed/deviceCsvOwnedKeys'
import { harvestKindErrorFromException } from './harvestKindError'
import {
  finalizeBudgetAbortedHarvest,
  HarvestBudgetAbortedError,
  isHarvestAbortError,
  shouldStopHarvestForAuthError,
  throwIfHarvestSignalAborted,
} from './harvestAbortOutcome'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../platformSettings/PlatformSettingsService'
import {
  computeAppointmentRangeWindows,
  APPOINTMENT_WINDOW_MAX_DAYS,
  SALE_ITEM_WINDOW_MAX_DAYS,
  type AppointmentWindow,
} from './appointmentHarvestWindows'
import { runWindowsWith503Bisect } from './harvestWindowBisect'
import {
  ensureDualWrittenWatermarksOnGateOpen,
  ensurePolicyCatchUpAfterCsvGate,
  ensurePracticeWidePolicyListWatermark,
  getIncrementalUpdatedThrough,
  getPendingNestedPolicyPatientEhrIds,
  mergeIncrementalState,
  mergePatientMeasuresState,
  shouldSkipDualWriteNullWatermark,
  shouldSkipUntilPatientCsvGate,
  mergePendingNestedPolicyPatientEhrIds,
  readHarvestState,
} from './harvestState'
import {
  assertAcceptingNewIngest,
  assertNoRunningIngestForOrg,
  launchIngestWork,
} from './ingestRunRegistry'
import {
  launchAttendedIngestWork,
  LostOrgIngestLeaseError,
  type AttendedIngestLease,
} from './orgIngestLease'
import {
  harvestAllNoahClinicalPatients,
  harvestNoahClinicalBatch,
  patientMeasurePatientsSummaryFields,
  type NoahClinicalPatientStats,
} from './noahClinicalHarvest'
import { createHarvestHeartbeat, type HarvestHeartbeat } from './harvestHeartbeat'
import {
  findCdrPrimaryLocationLink,
  pickCdrPrimaryLocationLink,
} from '../locations/findCdrPrimaryLocationLink'
import {
  applyDualWrittenFact,
  harvestRunnerOrder,
  isPatientCsvGateOpen,
  metadataHarvestOrder,
  type DualWrittenEntity,
  type MergeChannel,
  type MissingTPolicy,
} from './ingestGraph'
import type { SunoSplitGetStore } from './sunoSplit/sunoSplitPorts'
import { importPendingFeedFiles } from './sunoFeed/importPendingFeedFiles'
import { drainFeedImportCandidates, listFeedImportCandidates } from './sunoFeed/feedCandidates'
import { feedImportBudgetMs, shouldSkipFeedDrainResidual } from './sunoFeed/feedImportConstants'
import { orgHasBillingFacts, shouldSkipSaleItemHarvest } from './billingRemapGate'
import { AUDG_COLLECTION_ONLY_CREATED_NOTE } from './audgBackfillAccounting'
import {
  assertClinicalMeasuresBackfillStart,
  clinicalMeasuresAudgSummaryCounts,
  resolveClinicalMeasuresBackfillOptions,
  type ClinicalMeasuresBackfillOptions,
  type ResolvedClinicalMeasuresBackfill,
} from './clinicalMeasuresBackfillGate'

const FEED_DRAIN_RESIDUAL_KINDS = new Set<string>([
  'patient',
  'visit',
  'patient_policy',
  'device',
  'line_item',
])

export type FeedDrainSummary = {
  drainUntilEmpty: true
  remaining: number
  budgetStopped: boolean
  skipResidual: boolean
  walkerElapsedMs: number
}

export type HarvestKind =
  | 'clinic'
  | 'ehr_user'
  | 'appointment_type'
  | 'tag'
  | 'managed_care_plan'
  | 'referral_source'
  | 'patient'
  | 'patient_policy'
  | 'visit'
  | 'device'
  | 'line_item'
  | 'intake_submission'
  | 'noah_clinical'

export type HarvestMode = 'incremental' | 'full'
export type HarvestProfile = 'all' | 'metadata'

export function shouldRunFeedImport(opts: {
  importPendingFeedFiles?: boolean
  splitGet?: SunoSplitGetStore
}): opts is { importPendingFeedFiles: true; splitGet: SunoSplitGetStore } {
  return opts.importPendingFeedFiles === true && opts.splitGet != null
}

export type KindCounts = Record<
  HarvestKind,
  {
    seen: number
    created: number
    updated: number
    unchanged: number
    skipped: number
    written: number
  }
>

export type FactUpsertOutcome = 'created' | 'updated' | 'unchanged' | 'skipped' | false

export const METADATA_HARVEST_ORDER = metadataHarvestOrder

/** Derived from the ingest graph runner subgraph. `noah_clinical` is a dedicated action. */
const HARVEST_ORDER: readonly Exclude<HarvestKind, 'noah_clinical'>[] = harvestRunnerOrder

const ALL_KINDS_FOR_SUMMARY: readonly HarvestKind[] = [...HARVEST_ORDER, 'noah_clinical']

function kindCountsSummary(counts: KindCounts): Record<string, number> {
  return Object.fromEntries(ALL_KINDS_FOR_SUMMARY.map((k) => [k, counts[k].seen]))
}

function kindWrittenSummary(counts: KindCounts): Record<string, number> {
  return Object.fromEntries(
    ALL_KINDS_FOR_SUMMARY.map((k) => [k, counts[k].created + counts[k].updated]),
  )
}

function kindCreatedSummary(counts: KindCounts): Record<string, number> {
  return Object.fromEntries(ALL_KINDS_FOR_SUMMARY.map((k) => [k, counts[k].created]))
}

function kindUpdatedSummary(counts: KindCounts): Record<string, number> {
  return Object.fromEntries(ALL_KINDS_FOR_SUMMARY.map((k) => [k, counts[k].updated]))
}

function kindUnchangedSummary(counts: KindCounts): Record<string, number> {
  return Object.fromEntries(ALL_KINDS_FOR_SUMMARY.map((k) => [k, counts[k].unchanged]))
}

function sumParseRejected(
  stats: readonly { parseRejected?: Record<NoahParseRejectionReason, number> }[],
): Record<NoahParseRejectionReason, number> {
  const totals = emptyParseRejectedCounts()
  for (const row of stats) {
    if (row.parseRejected == null) continue
    for (const reason of Object.keys(totals) as NoahParseRejectionReason[]) {
      totals[reason] += row.parseRejected[reason] ?? 0
    }
  }
  return totals
}

function kindSkippedSummary(counts: KindCounts): Record<string, number> {
  return Object.fromEntries(ALL_KINDS_FOR_SUMMARY.map((k) => [k, counts[k].skipped]))
}

function recordFactOutcome(
  counts: KindCounts,
  kind: HarvestKind,
  outcome: FactUpsertOutcome,
): void {
  if (outcome === 'skipped') {
    counts[kind].skipped++
    return
  }
  if (outcome === false) return
  if (outcome === 'created') {
    counts[kind].created++
    counts[kind].written++
    return
  }
  if (outcome === 'updated') {
    counts[kind].updated++
    counts[kind].written++
    return
  }
  counts[kind].unchanged++
}

function emptyKindCounts(): KindCounts {
  return {
    clinic: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    ehr_user: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    appointment_type: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    tag: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    managed_care_plan: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    referral_source: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    patient: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    patient_policy: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    visit: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    device: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    line_item: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    intake_submission: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    noah_clinical: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
  }
}

function isIncrementalKind(kind: HarvestKind): kind is IncrementalHarvestKind {
  return (INCREMENTAL_HARVEST_KINDS as readonly string[]).includes(kind)
}

function classifyFactOutcome(
  wasNew: boolean,
  factIsNew: boolean,
): 'created' | 'updated' | 'unchanged' {
  if (!wasNew) return 'unchanged'
  return factIsNew ? 'created' : 'updated'
}

/** @internal exported for unit tests */
export { classifyFactOutcome }

function numIdToString(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  if (typeof v === 'string' && v.trim().length > 0) return v.trim()
  return null
}

function extractEhrRecordId(payload: unknown): string | null {
  if (!isRecord(payload)) return null
  return numIdToString(payload.id)
}

function practiceIdMatches(payload: unknown, expectedPracticeId: string): boolean {
  if (!isRecord(payload)) return false
  const practice = payload.practice
  if (!isRecord(practice)) return true
  const id = numIdToString(practice.id)
  if (id == null) return true
  return id === expectedPracticeId
}

function serializeError(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

type HashResult = { hashVersion: number; hex: string }

function hashForKind(kind: HarvestKind, payload: unknown): HashResult {
  switch (kind) {
    case 'clinic':
      return hashSunoClinicV1Payload(payload)
    case 'ehr_user':
      return hashSunoEhrUserV1Payload(payload)
    case 'appointment_type':
      return hashSunoAppointmentTypeV1Payload(payload)
    case 'tag':
      return hashSunoTagV1Payload(payload)
    case 'managed_care_plan':
      return hashSunoManagedCarePlanV1Payload(payload)
    case 'referral_source':
      return hashSunoReferralSourceV1Payload(payload)
    case 'patient':
      return hashSunoPatientV1Payload(payload)
    case 'patient_policy':
      return hashSunoInsurancePolicyV1Payload(payload)
    case 'visit':
      return hashSunoAppointmentV1Payload(payload)
    case 'device':
      return hashSunoDeviceV1Payload(payload)
    case 'line_item':
      return hashSunoSaleItemV1Payload(payload)
    case 'intake_submission':
    case 'noah_clinical':
      throw new Error(`${kind} uses dedicated harvest path`)
  }
}

export type { ClinicalMeasuresBackfillOptions, ResolvedClinicalMeasuresBackfill }

export type CdrHarvestServiceDeps = {
  dataSource: DataSource
  encryptedFields: EncryptedFieldService
  platformSettings: PlatformSettingsService
  createSunoClient?: (token: string, signal?: AbortSignal) => SunoClient
}

export class CdrHarvestService {
  /** Location time zones seen during this process. Harvest runs are long; zones do not change mid-run. */
  private readonly locationTimeZoneById = new Map<number, string | null>()

  constructor(private readonly deps: CdrHarvestServiceDeps) {}

  /** Decrypts the org's EHR bearer token; throws loudly rather than harvesting blind. */
  private async resolveBearerToken(org: Org, connection: OrgEhrConnection): Promise<string> {
    return getOrgEhrBearerTokenPlaintext(
      this.deps.encryptedFields,
      org.slug,
      connection.bearerTokenCiphertext,
    )
  }

  /** Builds a Suno client from platform settings (or the test hook). */
  private async createHarvestClient(token: string, signal?: AbortSignal): Promise<SunoClient> {
    if (this.deps.createSunoClient != null) {
      return this.deps.createSunoClient(token, signal)
    }
    const opts = await this.deps.platformSettings.getSunoClientOptions()
    return new SunoClient({
      baseUrl: opts.baseUrl,
      token,
      maxRetries: opts.maxRetries,
      maxRateLimitRetries: opts.maxRateLimitRetries,
      pageDelayMs: opts.pageDelayMs,
      signal,
    })
  }

  async runHarvest(
    orgId: number,
    actorUserId: number | null,
    options: {
      mode?: HarvestMode
      profile?: HarvestProfile
      sourceRef?: string
      awaitCompletion?: boolean
      /** Scheduled tick already holds the per-org lease; do not acquire again. */
      leaseHeldByCaller?: boolean
      onHeartbeat?: () => Promise<void>
      /** Scheduled tick / `cdr-harvest --org` only. Default off. */
      importPendingFeedFiles?: boolean
      splitGet?: SunoSplitGetStore
      /** Import-pending queue: CSV-first under the drain budget. */
      drainUntilEmpty?: boolean
      signal?: AbortSignal
      stopOnAuthError?: boolean
      skipLastSyncUpdateOnAbort?: boolean
      excludeKinds?: readonly HarvestKind[]
      now?: () => Date
    } = {},
  ): Promise<{ runSlug: string }> {
    const mode = options.mode ?? 'incremental'
    const profile = options.profile ?? 'all'
    const awaitCompletion = options.awaitCompletion === true
    assertAcceptingNewIngest()
    await assertOrgEligibleForCdrWrite(this.deps.dataSource, orgId)
    await assertNoRunningIngestForOrg(this.deps.dataSource, orgId)

    const org = await this.deps.dataSource.getRepository(Org).findOneByOrFail({ id: orgId })
    if (org.ehrSystem == null || org.ehrPracticeId == null) {
      throw new Error('Org missing ehr_system or ehr_practice_id')
    }

    const connection = await this.deps.dataSource
      .getRepository(OrgEhrConnection)
      .findOneBy({ orgId })
    if (connection == null) {
      throw new Error('Org EHR connection not configured')
    }

    const sourceRef =
      options.sourceRef ?? (mode === 'full' ? 'suno-full-resync' : 'suno-incremental-sync')

    const runRepo = this.deps.dataSource.getRepository(CdrIngestionRun)
    const nowFn = options.now ?? (() => new Date())
    const createRun = async () => {
      const run = runRepo.create({
        orgId,
        ehrSystem: org.ehrSystem,
        importMechanism: CDR_IMPORT_MECHANISM_BY_KEY.get('api_harvest')!.code,
        sourceRef,
        actorUserId,
        startedAt: nowFn(),
        status: 'running',
      })
      await runRepo.save(run)
      return run
    }

    const executeOpts = {
      importPendingFeedFiles: options.importPendingFeedFiles,
      splitGet: options.splitGet,
      drainUntilEmpty: options.drainUntilEmpty,
      signal: options.signal,
      stopOnAuthError: options.stopOnAuthError,
      skipLastSyncUpdateOnAbort: options.skipLastSyncUpdateOnAbort,
      excludeKinds: options.excludeKinds,
      now: nowFn,
    }

    if (options.leaseHeldByCaller === true) {
      const run = await createRun()
      await launchIngestWork({
        run,
        awaitCompletion,
        work: () =>
          this.executeHarvest(
            org,
            connection,
            run,
            mode,
            profile,
            options.onHeartbeat,
            executeOpts,
          ),
        onUnhandledError: (err) => {
          console.error('CDR harvest background failed', err)
        },
      })
      return { runSlug: run.slug }
    }

    const run = await launchAttendedIngestWork({
      dataSource: this.deps.dataSource,
      orgId,
      createRun,
      awaitCompletion,
      work: (held, lease) =>
        this.executeHarvest(
          org,
          connection,
          held as CdrIngestionRun,
          mode,
          profile,
          async () => {
            await lease.renew()
            await options.onHeartbeat?.()
          },
          executeOpts,
        ),
      onUnhandledError: (err) => {
        console.error('CDR harvest background failed', err)
      },
    })
    return { runSlug: (run as CdrIngestionRun).slug }
  }

  async runAppointmentBackfill(
    orgId: number,
    fromMoment: Date,
    actorUserId: number | null,
  ): Promise<{ runSlug: string }> {
    assertAcceptingNewIngest()
    await assertOrgEligibleForCdrWrite(this.deps.dataSource, orgId)
    await assertNoRunningIngestForOrg(this.deps.dataSource, orgId)

    const org = await this.deps.dataSource.getRepository(Org).findOneByOrFail({ id: orgId })
    if (org.ehrSystem == null || org.ehrPracticeId == null) {
      throw new Error('Org missing ehr_system or ehr_practice_id')
    }

    const connection = await this.deps.dataSource
      .getRepository(OrgEhrConnection)
      .findOneBy({ orgId })
    if (connection == null) {
      throw new Error('Org EHR connection not configured')
    }

    const runRepo = this.deps.dataSource.getRepository(CdrIngestionRun)
    const run = await launchAttendedIngestWork({
      dataSource: this.deps.dataSource,
      orgId,
      createRun: async () => {
        const created = runRepo.create({
          orgId,
          ehrSystem: org.ehrSystem,
          importMechanism: CDR_IMPORT_MECHANISM_BY_KEY.get('api_harvest')!.code,
          sourceRef: `suno-appointment-range-from-${fromMoment.toISOString()}`,
          actorUserId,
          startedAt: new Date(),
          status: 'running',
        })
        await runRepo.save(created)
        return created
      },
      awaitCompletion: false,
      work: (held, lease) =>
        this.executeAppointmentBackfillBackground(
          org,
          connection,
          held as CdrIngestionRun,
          fromMoment,
          lease,
        ),
      onUnhandledError: (err) => {
        console.error('CDR appointment backfill background failed', err)
      },
    })

    return { runSlug: (run as CdrIngestionRun).slug }
  }

  async runClinicalMeasuresBackfill(
    orgId: number,
    actorUserId: number | null,
    options?: ClinicalMeasuresBackfillOptions,
  ): Promise<{ runSlug: string }> {
    const backfill = resolveClinicalMeasuresBackfillOptions(options)
    assertClinicalMeasuresBackfillStart(backfill)
    assertAcceptingNewIngest()
    await assertOrgEligibleForCdrWrite(this.deps.dataSource, orgId)
    await assertNoRunningIngestForOrg(this.deps.dataSource, orgId)

    const org = await this.deps.dataSource.getRepository(Org).findOneByOrFail({ id: orgId })
    if (org.ehrSystem == null || org.ehrPracticeId == null) {
      throw new Error('Org missing ehr_system or ehr_practice_id')
    }

    const connection = await this.deps.dataSource
      .getRepository(OrgEhrConnection)
      .findOneBy({ orgId })
    if (connection == null) {
      throw new Error('Org EHR connection not configured')
    }

    const runRepo = this.deps.dataSource.getRepository(CdrIngestionRun)
    const run = await launchAttendedIngestWork({
      dataSource: this.deps.dataSource,
      orgId,
      createRun: async () => {
        const created = runRepo.create({
          orgId,
          ehrSystem: org.ehrSystem,
          importMechanism: CDR_IMPORT_MECHANISM_BY_KEY.get('api_harvest')!.code,
          sourceRef: 'suno-clinical-measures-backfill',
          actorUserId,
          startedAt: new Date(),
          status: 'running',
        })
        await runRepo.save(created)
        return created
      },
      awaitCompletion: options?.awaitCompletion === true,
      work: (held, lease) =>
        this.executeClinicalMeasuresBackfillBackground(
          org,
          connection,
          held as CdrIngestionRun,
          lease,
          backfill,
        ),
      onUnhandledError: (err) => {
        console.error('CDR clinical measures backfill background failed', err)
      },
    })

    if (options?.awaitCompletion === true) {
      const settled = await runRepo.findOneBy({ id: (run as CdrIngestionRun).id })
      if (settled?.status === 'failed') {
        throw new Error(`clinical measures backfill run ${(run as CdrIngestionRun).slug} failed`)
      }
    }

    return { runSlug: (run as CdrIngestionRun).slug }
  }

  private async executeHarvest(
    org: Org,
    connection: OrgEhrConnection,
    run: CdrIngestionRun,
    mode: HarvestMode,
    profile: HarvestProfile = 'all',
    onHeartbeat?: () => Promise<void>,
    feed?: {
      importPendingFeedFiles?: boolean
      splitGet?: SunoSplitGetStore
      drainUntilEmpty?: boolean
      signal?: AbortSignal
      stopOnAuthError?: boolean
      skipLastSyncUpdateOnAbort?: boolean
      excludeKinds?: readonly HarvestKind[]
      now?: () => Date
    },
  ): Promise<void> {
    const counts = emptyKindCounts()
    let totalSeen = 0
    let totalWritten = 0
    let totalSkipped = 0
    const kindErrors: ReturnType<typeof harvestKindErrorFromException>[] = []
    let appointmentWindows: AppointmentWindowResult[] = []
    let nextHarvestState: HarvestState | null = connection.harvestState
    const runStartedAt = run.startedAt.toISOString()
    const kindsSucceeded = new Set<IncrementalHarvestKind>()
    let policyListWasUnscoped = false
    let stoppedForAuthError = false
    const nowFn = feed?.now ?? (() => new Date())
    const heartbeat = createHarvestHeartbeat(async () => {
      await this.flushHarvestHeartbeat(run, counts, onHeartbeat)
    })

    try {
      const token = await this.resolveBearerToken(org, connection)
      const client = await this.createHarvestClient(token, feed?.signal)
      await heartbeat.tick(true)

      const harvestOrder = profile === 'metadata' ? METADATA_HARVEST_ORDER : HARVEST_ORDER
      if (profile !== 'metadata') {
        nextHarvestState = ensurePracticeWidePolicyListWatermark(nextHarvestState)
      }
      policyListWasUnscoped =
        profile !== 'metadata' &&
        this.resolveUpdatedSince(mode, nextHarvestState, 'patient_policy') == null
      let nestedPolicyFailureCount = 0
      let metadataKindsFinished = 0
      let feedImported = false
      let gateOpenedThisTickMax: Date | null | undefined
      let skipResidual = false
      let feedDrain: FeedDrainSummary | undefined
      const applyGateOpenHarvestState = async (persistNow: boolean) => {
        nextHarvestState = ensurePolicyCatchUpAfterCsvGate(
          nextHarvestState,
          connection.patientCsvImportedAt,
        )
        const initInstant =
          gateOpenedThisTickMax != null ? gateOpenedThisTickMax.toISOString() : runStartedAt
        nextHarvestState = ensureDualWrittenWatermarksOnGateOpen(
          nextHarvestState,
          connection.patientCsvImportedAt,
          initInstant,
        )
        policyListWasUnscoped =
          this.resolveUpdatedSince(mode, nextHarvestState, 'patient_policy') == null
        if (persistNow && isPatientCsvGateOpen(connection.patientCsvImportedAt)) {
          await this.deps.dataSource.getRepository(OrgEhrConnection).update(connection.id, {
            harvestState: nextHarvestState as object,
          })
        }
      }
      if (profile !== 'metadata' && feed?.drainUntilEmpty === true && feed != null) {
        if (shouldRunFeedImport(feed)) {
          feedImported = true
          const pass = await importPendingFeedFiles({
            dataSource: this.deps.dataSource,
            org,
            connection,
            run,
            splitGet: feed.splitGet,
            budgetMs: feedImportBudgetMs(true),
            drainUntilEmpty: true,
            onHeartbeat: heartbeat.tick.bind(heartbeat),
            onPatientCsvGateOpened: (max) => {
              gateOpenedThisTickMax = max
            },
          })
          skipResidual = shouldSkipFeedDrainResidual({
            drainUntilEmpty: true,
            budgetStopped: pass.budgetStopped,
            walkerElapsedMs: pass.walkerElapsedMs,
          })
          feedDrain = {
            drainUntilEmpty: true,
            remaining: pass.remainingCandidateCount,
            budgetStopped: pass.budgetStopped,
            skipResidual,
            walkerElapsedMs: pass.walkerElapsedMs,
          }
          await applyGateOpenHarvestState(true)
        } else {
          // Queued drain but CSV cannot run (no splitGet). Write explicit
          // skipResidual false so honor-once / empty remaining can clear.
          const practiceId = org.ehrPracticeId
          const remaining =
            practiceId == null
              ? 0
              : drainFeedImportCandidates(
                  await listFeedImportCandidates(this.deps.dataSource, practiceId),
                ).length
          skipResidual = false
          feedDrain = {
            drainUntilEmpty: true,
            remaining,
            budgetStopped: false,
            skipResidual: false,
            walkerElapsedMs: 0,
          }
        }
      }
      for (const kind of harvestOrder) {
        throwIfHarvestSignalAborted(feed?.signal)
        if (
          !feedImported &&
          kind === 'patient' &&
          profile !== 'metadata' &&
          feed != null &&
          shouldRunFeedImport(feed)
        ) {
          feedImported = true
          await importPendingFeedFiles({
            dataSource: this.deps.dataSource,
            org,
            connection,
            run,
            splitGet: feed.splitGet,
            budgetMs: feedImportBudgetMs(false),
            onHeartbeat: heartbeat.tick.bind(heartbeat),
            onPatientCsvGateOpened: (max) => {
              gateOpenedThisTickMax = max
            },
          })
        }
        if (kind === 'patient' && profile !== 'metadata') {
          await applyGateOpenHarvestState(false)
        }
        if (skipResidual && FEED_DRAIN_RESIDUAL_KINDS.has(kind)) {
          continue
        }
        if (feed?.excludeKinds?.includes(kind)) {
          continue
        }
        if (
          shouldSkipUntilPatientCsvGate(kind, connection.patientCsvImportedAt) ||
          shouldSkipDualWriteNullWatermark(mode, kind, nextHarvestState)
        ) {
          continue
        }
        try {
          if (kind === 'intake_submission') {
            const intakeRes = await syncOrgIntakeSubmissions({
              dataSource: this.deps.dataSource,
              orgId: org.id,
              runId: run.id,
              client,
              mode,
              nowFn,
              signal: feed?.signal,
              onHeartbeat: heartbeat.tick.bind(heartbeat),
            })
            counts.intake_submission.seen += intakeRes.seen
            counts.intake_submission.created += intakeRes.created
            counts.intake_submission.written += intakeRes.created
            counts.intake_submission.unchanged += intakeRes.unchanged
            counts.intake_submission.skipped += intakeRes.skippedIncomplete
          } else if (kind === 'appointment_type') {
            await this.harvestAppointmentTypeKind(org, run, client, counts, heartbeat)
          } else if (kind === 'visit') {
            const visitResult = await this.harvestVisitKind(
              org,
              run,
              client,
              counts,
              mode,
              readHarvestState(nextHarvestState),
              heartbeat,
            )
            appointmentWindows = visitResult.windows
            if (visitResult.error == null) {
              kindsSucceeded.add('visit')
            }
            if (visitResult.error != null) {
              throw visitResult.error
            }
          } else if (kind === 'device') {
            const deviceResult = await this.harvestDeviceKind(
              org,
              run,
              client,
              counts,
              mode,
              nextHarvestState,
              heartbeat,
            )
            if (deviceResult.skipped !== true) {
              kindsSucceeded.add('device')
            }
          } else if (kind === 'line_item') {
            const saleItemResult = await this.harvestSaleItemKind(
              org,
              run,
              client,
              counts,
              mode,
              readHarvestState(nextHarvestState),
              heartbeat,
            )
            if (saleItemResult.skipped !== true && saleItemResult.error == null) {
              kindsSucceeded.add('line_item')
            }
            if (saleItemResult.error != null) {
              throw saleItemResult.error
            }
          } else {
            const result = await this.harvestKind(
              org,
              run,
              client,
              kind,
              counts,
              mode,
              nextHarvestState,
              heartbeat,
              connection.patientCsvImportedAt,
            )
            if (kind === 'patient') {
              nestedPolicyFailureCount = result.nestedPolicyFailedPatientEhrIds.length
              if (result.nestedPatientPolicies) {
                nextHarvestState = mergePendingNestedPolicyPatientEhrIds(
                  nextHarvestState,
                  result.nestedPolicyFailedPatientEhrIds,
                )
              }
            }
            if (isIncrementalKind(kind)) {
              kindsSucceeded.add(kind)
            }
          }
          await heartbeat.tick(true)
        } catch (e) {
          if (e instanceof LostOrgIngestLeaseError) throw e
          if (feed?.signal?.reason instanceof LostOrgIngestLeaseError) {
            throw feed.signal.reason
          }
          if (isHarvestAbortError(e, feed?.signal)) throw new HarvestBudgetAbortedError()
          const kindError = harvestKindErrorFromException(kind, e)
          kindErrors.push(kindError)
          console.error('CDR harvest kind failed', kindError)
          if (shouldStopHarvestForAuthError(kindError, feed?.stopOnAuthError)) {
            stoppedForAuthError = true
            break
          }
        }
        if ((METADATA_HARVEST_ORDER as readonly string[]).includes(kind)) {
          metadataKindsFinished++
        }
      }

      for (const kind of kindsSucceeded) {
        nextHarvestState = mergeIncrementalState(nextHarvestState, kind, runStartedAt)
      }
      if (kindsSucceeded.has('patient_policy') && policyListWasUnscoped) {
        nextHarvestState = mergePendingNestedPolicyPatientEhrIds(nextHarvestState, [])
      }

      for (const k of harvestOrder) {
        totalSeen += counts[k].seen
        totalWritten += counts[k].created + counts[k].updated
        totalSkipped += counts[k].skipped
      }

      const anyWritten = totalWritten > 0
      const anyFailed = kindErrors.length > 0
      const status = stoppedForAuthError
        ? 'failed'
        : anyFailed
          ? anyWritten
            ? 'partial'
            : 'failed'
          : 'succeeded'
      const prefixCompleted = metadataKindsFinished === METADATA_HARVEST_ORDER.length
      const isMetadataProfile = profile === 'metadata'

      await this.deps.dataSource.transaction(async (manager) => {
        await manager.getRepository(CdrIngestionRun).update(run.id, {
          finishedAt: new Date(),
          status,
          recordsSeen: totalSeen,
          recordsWritten: totalWritten,
          recordsSkipped: totalSkipped,
          errorsSummary: {
            harvest_mode: mode,
            ...(isMetadataProfile ? { harvest_profile: 'metadata' } : {}),
            records_seen_by_kind: kindCountsSummary(counts),
            records_written_by_kind: kindWrittenSummary(counts),
            records_created_by_kind: kindCreatedSummary(counts),
            records_updated_by_kind: kindUpdatedSummary(counts),
            records_unchanged_by_kind: kindUnchangedSummary(counts),
            records_skipped_by_kind: kindSkippedSummary(counts),
            kind_errors: kindErrors,
            kinds_succeeded: [...kindsSucceeded],
            ...(nestedPolicyFailureCount > 0
              ? { nested_patient_policy_failures: nestedPolicyFailureCount }
              : {}),
            ...(appointmentWindows.length > 0 ? { appointment_windows: appointmentWindows } : {}),
            ...(feedDrain != null ? { feed_drain: feedDrain } : {}),
          },
        })

        await manager.getRepository(OrgEhrConnection).update(connection.id, {
          ...(isMetadataProfile
            ? {}
            : {
                lastSyncAt: new Date(),
                lastSyncRunId: run.id,
                lastSyncStatus: status,
              }),
          harvestState: nextHarvestState as object,
          ...(prefixCompleted ? { metadataHydratedAt: new Date() } : {}),
        })
      })
    } catch (e) {
      if (e instanceof LostOrgIngestLeaseError) {
        await this.deps.dataSource.getRepository(CdrIngestionRun).update(run.id, {
          finishedAt: nowFn(),
          status: 'interrupted',
          errorsSummary: {
            interrupted_reason: 'lost_lease',
            records_seen_by_kind: kindCountsSummary(counts),
            ...(profile === 'metadata' ? { harvest_profile: 'metadata' } : {}),
          },
        })
        throw e
      }
      if (feed?.skipLastSyncUpdateOnAbort === true && isHarvestAbortError(e, feed?.signal)) {
        await finalizeBudgetAbortedHarvest({
          dataSource: this.deps.dataSource,
          runId: run.id,
          connectionId: connection.id,
          mode,
          profile,
          runStartedAt,
          harvestState: nextHarvestState,
          kindsSucceeded,
          policyListWasUnscoped,
          kindErrors,
          summaries: {
            seen: kindCountsSummary(counts),
            written: kindWrittenSummary(counts),
            created: kindCreatedSummary(counts),
            updated: kindUpdatedSummary(counts),
            unchanged: kindUnchangedSummary(counts),
            skipped: kindSkippedSummary(counts),
          },
          now: nowFn(),
        })
        return
      }
      await this.deps.dataSource.getRepository(CdrIngestionRun).update(run.id, {
        finishedAt: new Date(),
        status: 'failed',
        errorsSummary: {
          fatal: e instanceof Error ? e.message : String(e),
          records_seen_by_kind: kindCountsSummary(counts),
          ...(profile === 'metadata' ? { harvest_profile: 'metadata' } : {}),
        },
      })
      if (profile !== 'metadata') {
        await this.deps.dataSource.getRepository(OrgEhrConnection).update(connection.id, {
          lastSyncAt: new Date(),
          lastSyncRunId: run.id,
          lastSyncStatus: 'failed',
        })
      }
    }
  }

  async runClinicalMeasuresForPatient(
    orgId: number,
    patientId: number,
    actorUserId: number | null,
  ): Promise<{ runSlug: string }> {
    assertAcceptingNewIngest()
    await assertOrgEligibleForCdrWrite(this.deps.dataSource, orgId)
    await assertNoRunningIngestForOrg(this.deps.dataSource, orgId)

    const org = await this.deps.dataSource.getRepository(Org).findOneByOrFail({ id: orgId })
    if (org.ehrSystem == null || org.ehrPracticeId == null) {
      throw new Error('Org missing ehr_system or ehr_practice_id')
    }

    const patient = await this.deps.dataSource.getRepository(CdrPatient).findOneBy({
      id: patientId,
      orgId,
    })
    if (patient == null) {
      throw new Error('Patient not found')
    }
    if (patient.ehrId == null) {
      throw new Error('Patient missing EHR id')
    }

    const connection = await this.deps.dataSource
      .getRepository(OrgEhrConnection)
      .findOneBy({ orgId })
    if (connection == null) {
      throw new Error('Org EHR connection not configured')
    }

    const runRepo = this.deps.dataSource.getRepository(CdrIngestionRun)
    const run = await launchAttendedIngestWork({
      dataSource: this.deps.dataSource,
      orgId,
      createRun: async () => {
        const created = runRepo.create({
          orgId,
          ehrSystem: org.ehrSystem,
          importMechanism: CDR_IMPORT_MECHANISM_BY_KEY.get('api_harvest')!.code,
          sourceRef: `suno-clinical-measures-patient-${patient.slug}`,
          actorUserId,
          startedAt: new Date(),
          status: 'running',
        })
        await runRepo.save(created)
        return created
      },
      awaitCompletion: false,
      work: (held, lease) =>
        this.executeClinicalMeasuresForPatientBackground(
          org,
          connection,
          held as CdrIngestionRun,
          patient,
          lease,
        ),
      onUnhandledError: (err) => {
        console.error('CDR clinical measures patient sync background failed', err)
      },
    })

    return { runSlug: (run as CdrIngestionRun).slug }
  }

  private async executeAppointmentBackfillBackground(
    org: Org,
    connection: OrgEhrConnection,
    run: CdrIngestionRun,
    fromMoment: Date,
    lease: AttendedIngestLease,
  ): Promise<void> {
    const counts = emptyKindCounts()
    let appointmentWindows: AppointmentWindowResult[] = []
    const heartbeat = createHarvestHeartbeat(async () => {
      lease.throwIfAborted()
      await this.flushHarvestHeartbeat(run, counts, () => lease.renew())
    })

    try {
      const token = await this.resolveBearerToken(org, connection)
      const client = await this.createHarvestClient(token)

      const windows = computeAppointmentRangeWindows({ fromMoment })
      const visitResult = await this.harvestVisitWindows(
        org,
        run,
        client,
        counts,
        windows,
        undefined,
        heartbeat,
      )
      appointmentWindows = visitResult.windows
      if (visitResult.error != null) {
        throw visitResult.error
      }

      await this.deps.dataSource.transaction(async (manager) => {
        await manager.getRepository(CdrIngestionRun).update(run.id, {
          finishedAt: new Date(),
          status: 'succeeded',
          recordsSeen: counts.visit.seen,
          recordsWritten: counts.visit.created + counts.visit.updated,
          recordsSkipped: counts.visit.skipped,
          errorsSummary: {
            records_seen_by_kind: Object.fromEntries(HARVEST_ORDER.map((k) => [k, counts[k].seen])),
            records_written_by_kind: Object.fromEntries(
              HARVEST_ORDER.map((k) => [k, counts[k].created + counts[k].updated]),
            ),
            records_skipped_by_kind: Object.fromEntries(
              HARVEST_ORDER.map((k) => [k, counts[k].skipped]),
            ),
            kind_errors: [],
            appointment_windows: appointmentWindows,
            appointment_range_from: fromMoment.toISOString(),
          },
        })

        await manager.getRepository(OrgEhrConnection).update(connection.id, {
          lastSyncAt: new Date(),
          lastSyncRunId: run.id,
          lastSyncStatus: 'succeeded',
        })
      })
    } catch (e) {
      if (e instanceof LostOrgIngestLeaseError) throw e
      await this.deps.dataSource.getRepository(CdrIngestionRun).update(run.id, {
        finishedAt: new Date(),
        status: 'failed',
        errorsSummary: {
          fatal: e instanceof Error ? e.message : String(e),
          records_seen_by_kind: Object.fromEntries(HARVEST_ORDER.map((k) => [k, counts[k].seen])),
          ...(appointmentWindows.length > 0 ? { appointment_windows: appointmentWindows } : {}),
          appointment_range_from: fromMoment.toISOString(),
        },
      })
      await this.deps.dataSource.getRepository(OrgEhrConnection).update(connection.id, {
        lastSyncAt: new Date(),
        lastSyncRunId: run.id,
        lastSyncStatus: 'failed',
      })
    }
  }

  private async executeClinicalMeasuresForPatientBackground(
    org: Org,
    connection: OrgEhrConnection,
    run: CdrIngestionRun,
    patient: CdrPatient,
    lease: AttendedIngestLease,
  ): Promise<void> {
    const counts = emptyKindCounts()
    let noahClinicalStats: NoahClinicalPatientStats[] = []

    try {
      const token = await this.resolveBearerToken(org, connection)
      const client = await this.createHarvestClient(token)

      const { stats, decodeFailures } = await harvestNoahClinicalBatch({
        dataSource: this.deps.dataSource,
        org,
        run,
        client,
        patients: [patient],
        counts: counts.noah_clinical,
        actorUserId: run.actorUserId,
        measuresOnly: true,
        onAbort: () => lease.throwIfAborted(),
      })
      noahClinicalStats = stats

      const patientFailed = stats.some((s) => s.status === 'failed')
      const status = patientFailed
        ? counts.noah_clinical.written > 0
          ? 'partial'
          : 'failed'
        : 'succeeded'

      await this.deps.dataSource.transaction(async (manager) => {
        await manager.getRepository(CdrIngestionRun).update(run.id, {
          finishedAt: new Date(),
          status,
          recordsSeen: counts.noah_clinical.seen,
          recordsWritten: counts.noah_clinical.written,
          recordsSkipped: counts.noah_clinical.skipped,
          errorsSummary: {
            clinical_measures_patient_slug: patient.slug,
            records_seen_by_kind: kindCountsSummary(counts),
            records_written_by_kind: kindWrittenSummary(counts),
            records_skipped_by_kind: kindSkippedSummary(counts),
            kind_errors: [],
            patient_measure_decode_failures: decodeFailures,
            patient_measure_parse_rejected: sumParseRejected(noahClinicalStats),
            ...patientMeasurePatientsSummaryFields(noahClinicalStats),
          },
        })

        await manager.getRepository(OrgEhrConnection).update(connection.id, {
          lastSyncAt: new Date(),
          lastSyncRunId: run.id,
          lastSyncStatus: status,
        })
      })
    } catch (e) {
      if (e instanceof LostOrgIngestLeaseError) throw e
      await this.deps.dataSource.getRepository(CdrIngestionRun).update(run.id, {
        finishedAt: new Date(),
        status: 'failed',
        errorsSummary: {
          clinical_measures_patient_slug: patient.slug,
          fatal: e instanceof Error ? e.message : String(e),
          records_seen_by_kind: kindCountsSummary(counts),
          ...patientMeasurePatientsSummaryFields(noahClinicalStats),
        },
      })
      await this.deps.dataSource.getRepository(OrgEhrConnection).update(connection.id, {
        lastSyncAt: new Date(),
        lastSyncRunId: run.id,
        lastSyncStatus: 'failed',
      })
    }
  }

  private async executeClinicalMeasuresBackfillBackground(
    org: Org,
    connection: OrgEhrConnection,
    run: CdrIngestionRun,
    lease: AttendedIngestLease,
    backfill: ResolvedClinicalMeasuresBackfill,
  ): Promise<void> {
    const counts = emptyKindCounts()
    let noahClinicalStats: NoahClinicalPatientStats[] = []

    try {
      const token = await this.resolveBearerToken(org, connection)
      const client = await this.createHarvestClient(token)

      const batchSize = getSunoNoahPatientBatchSize()
      const backfillResult = await harvestAllNoahClinicalPatients({
        dataSource: this.deps.dataSource,
        org,
        run,
        client,
        counts: counts.noah_clinical,
        actorUserId: run.actorUserId,
        batchSize,
        initialState: { nextPatientId: null, fullPassCompletedAt: null },
        onAbort: () => lease.throwIfAborted(),
        dryRun: backfill.dryRun,
        skipUnchangedAudg: true,
      })
      noahClinicalStats = backfillResult.stats
      const finishedAt = new Date().toISOString()
      const backfillMeta = {
        patientsProcessed: backfillResult.patientsProcessed,
        batchCount: backfillResult.batchCount,
        decodeFailures: backfillResult.decodeFailures,
        parseRejected: sumParseRejected(backfillResult.stats),
        operatorSlug: backfill.operatorSlug,
        environment: backfill.environment,
        startedAt: run.startedAt.toISOString(),
        finishedAt,
        commitSha: backfill.commitSha,
        ...(backfill.markGoUrl != null ? { markGoUrl: backfill.markGoUrl } : {}),
        ...clinicalMeasuresAudgSummaryCounts(backfill.dryRun, backfillResult.audg),
        audg_collection_only_created_note: AUDG_COLLECTION_ONLY_CREATED_NOTE,
      }

      const patientFailures = noahClinicalStats.filter((s) => s.status === 'failed').length
      const status =
        patientFailures > 0
          ? counts.noah_clinical.written > 0
            ? 'partial'
            : 'failed'
          : 'succeeded'

      const nextHarvestState = mergePatientMeasuresState(
        readHarvestState(connection.harvestState),
        {
          nextPatientId: backfillResult.nextState.nextPatientId,
          fullPassCompletedAt: backfillResult.nextState.fullPassCompletedAt,
        },
      )

      await this.deps.dataSource.transaction(async (manager) => {
        await manager.getRepository(CdrIngestionRun).update(run.id, {
          finishedAt: new Date(),
          status,
          recordsSeen: counts.noah_clinical.seen,
          recordsWritten: counts.noah_clinical.written,
          recordsSkipped: counts.noah_clinical.skipped,
          errorsSummary: {
            clinical_measures_backfill: true,
            records_seen_by_kind: kindCountsSummary(counts),
            records_written_by_kind: kindWrittenSummary(counts),
            records_skipped_by_kind: kindSkippedSummary(counts),
            kind_errors: [],
            patient_measure_backfill: backfillMeta,
            ...patientMeasurePatientsSummaryFields(noahClinicalStats),
          },
        })

        if (!backfill.dryRun) {
          await manager.getRepository(OrgEhrConnection).update(connection.id, {
            lastSyncAt: new Date(),
            lastSyncRunId: run.id,
            lastSyncStatus: status,
            harvestState: nextHarvestState as object,
          })
        }
      })
    } catch (e) {
      if (e instanceof LostOrgIngestLeaseError) throw e
      await this.deps.dataSource.getRepository(CdrIngestionRun).update(run.id, {
        finishedAt: new Date(),
        status: 'failed',
        errorsSummary: {
          clinical_measures_backfill: true,
          fatal: e instanceof Error ? e.message : String(e),
          records_seen_by_kind: kindCountsSummary(counts),
          ...patientMeasurePatientsSummaryFields(noahClinicalStats),
        },
      })
      if (!backfill.dryRun) {
        await this.deps.dataSource.getRepository(OrgEhrConnection).update(connection.id, {
          lastSyncAt: new Date(),
          lastSyncRunId: run.id,
          lastSyncStatus: 'failed',
        })
      }
    }
  }

  private resolveUpdatedSince(
    mode: HarvestMode,
    harvestState: HarvestState | null | undefined,
    kind: IncrementalHarvestKind,
  ): Date | undefined {
    if (mode === 'full') return undefined
    const raw = getIncrementalUpdatedThrough(harvestState, kind)
    if (raw == null) return undefined
    const parsed = new Date(raw)
    return Number.isNaN(parsed.getTime()) ? undefined : parsed
  }

  private async harvestDeviceKind(
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
    mode: HarvestMode,
    harvestState: HarvestState | null | undefined,
    heartbeat?: HarvestHeartbeat,
  ): Promise<{ skipped?: boolean }> {
    const updatedSince = this.resolveUpdatedSince(mode, harvestState, 'device')
    for await (const payload of client.listDevices({ updatedSince })) {
      counts.device.seen++
      await heartbeat?.tick()
      if (!practiceIdMatches(payload, org.ehrPracticeId!)) {
        counts.device.skipped++
        continue
      }

      const patientEhrId = extractSunoDevicePatientEhrId(payload)
      if (patientEhrId == null) {
        counts.device.skipped++
        continue
      }

      const ehrRecordId = extractEhrRecordId(payload)
      const slimPayload = buildSunoDeviceSlimCapture(payload) ?? payload
      const { hashVersion, hex } = hashSunoDeviceV1Payload(payload)

      await this.deps.dataSource.transaction(async (manager) => {
        const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
          orgId: org.id,
          ehrSystem: org.ehrSystem!,
          ehrRecordKind: 'patient_device',
          ehrRecordId,
          payloadHash: hex,
          hashVersion,
          rawPayload: slimPayload,
          runId: run.id,
        })

        const partial = projectCdrPatientDeviceFromSunoV1(payload)
        if (partial.ehrId == null) {
          counts.device.skipped++
          return
        }

        const patient = await manager.getRepository(CdrPatient).findOne({
          where: { orgId: org.id, ehrSystem: org.ehrSystem!, ehrId: patientEhrId },
        })
        if (patient == null) {
          counts.device.skipped++
          return
        }

        const { isNew: factIsNew } = await this.upsertFact(
          manager,
          CdrPatientDevice,
          org.id,
          org.ehrSystem!,
          { ...partial, patientId: patient.id },
          captureId,
        )
        recordFactOutcome(counts, 'device', classifyFactOutcome(wasNew, factIsNew))
      })
    }
    return {}
  }

  private async harvestKind(
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    kind: HarvestKind,
    counts: KindCounts,
    mode: HarvestMode,
    harvestState: HarvestState | null | undefined,
    heartbeat?: HarvestHeartbeat,
    patientCsvImportedAt?: Date | null,
  ): Promise<{
    nestedPolicyFailedPatientEhrIds: string[]
    nestedPatientPolicies: boolean
  }> {
    const updatedSince =
      isIncrementalKind(kind) && kind !== 'device' && kind !== 'visit'
        ? this.resolveUpdatedSince(mode, harvestState, kind)
        : undefined
    const iterator = this.iteratorForKind(client, kind, updatedSince)
    const nestedFailedIds: string[] = []
    const nestedSucceededPending = new Set<string>()
    const nestPatientPolicies = this.shouldNestPatientPolicies(
      mode,
      harvestState,
      kind,
      patientCsvImportedAt,
    )
    if (nestPatientPolicies) {
      for (const patientEhrId of getPendingNestedPolicyPatientEhrIds(harvestState)) {
        await heartbeat?.tick()
        const ok = await this.harvestPoliciesForPatient(
          org,
          run,
          client,
          counts,
          patientEhrId,
          heartbeat,
        )
        if (ok) nestedSucceededPending.add(patientEhrId)
        else nestedFailedIds.push(patientEhrId)
      }
    }
    for await (const payload of iterator) {
      counts[kind].seen++
      await heartbeat?.tick()
      if (!practiceIdMatches(payload, org.ehrPracticeId!)) {
        counts[kind].skipped++
        continue
      }

      const ehrRecordId = extractEhrRecordId(payload)
      const { hashVersion, hex } = hashForKind(kind, payload)

      await this.deps.dataSource.transaction(async (manager) => {
        const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
          orgId: org.id,
          ehrSystem: org.ehrSystem!,
          ehrRecordKind: kind,
          ehrRecordId,
          payloadHash: hex,
          hashVersion,
          rawPayload: payload,
          runId: run.id,
        })

        const outcome = await this.projectFactRow(
          manager,
          org,
          run,
          kind,
          payload,
          captureId,
          wasNew,
        )
        recordFactOutcome(counts, kind, outcome)
      })

      if (nestPatientPolicies && ehrRecordId != null) {
        if (nestedSucceededPending.has(ehrRecordId)) continue
        const ok = await this.harvestPoliciesForPatient(
          org,
          run,
          client,
          counts,
          ehrRecordId,
          heartbeat,
        )
        if (ok) {
          const idx = nestedFailedIds.indexOf(ehrRecordId)
          if (idx >= 0) nestedFailedIds.splice(idx, 1)
        } else if (!nestedFailedIds.includes(ehrRecordId)) {
          nestedFailedIds.push(ehrRecordId)
        }
      }
    }
    return {
      nestedPolicyFailedPatientEhrIds: nestedFailedIds,
      nestedPatientPolicies: nestPatientPolicies,
    }
  }

  /** Nested `?patient=` only on a gated, watermarked incremental patient walk. */
  private shouldNestPatientPolicies(
    mode: HarvestMode,
    harvestState: HarvestState | null | undefined,
    kind: HarvestKind,
    patientCsvImportedAt?: Date | null,
  ): boolean {
    return (
      kind === 'patient' &&
      mode === 'incremental' &&
      isPatientCsvGateOpen(patientCsvImportedAt) &&
      this.resolveUpdatedSince(mode, harvestState, 'patient') != null &&
      this.resolveUpdatedSince(mode, harvestState, 'patient_policy') != null
    )
  }

  /**
   * Watermarked incremental overlap and single-patient refresh: `/v1/insurance-policies/?patient=`.
   * Not used on full walks, unscoped patient walks, or first-CSV policy catch-up.
   * One patient's Suno error must not abort the rest of the walk;
   * failed EHR ids are retried on a later incremental tick.
   */
  private async harvestPoliciesForPatient(
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
    patientEhrId: string,
    heartbeat?: HarvestHeartbeat,
  ): Promise<boolean> {
    try {
      for await (const payload of client.listInsurancePolicies({ patientEhrId })) {
        counts.patient_policy.seen++
        await heartbeat?.tick()
        if (!practiceIdMatches(payload, org.ehrPracticeId!)) {
          counts.patient_policy.skipped++
          continue
        }

        const ehrRecordId = extractEhrRecordId(payload)
        const { hashVersion, hex } = hashForKind('patient_policy', payload)

        await this.deps.dataSource.transaction(async (manager) => {
          const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
            orgId: org.id,
            ehrSystem: org.ehrSystem!,
            ehrRecordKind: 'patient_policy',
            ehrRecordId,
            payloadHash: hex,
            hashVersion,
            rawPayload: payload,
            runId: run.id,
          })

          const outcome = await this.projectFactRow(
            manager,
            org,
            run,
            'patient_policy',
            payload,
            captureId,
            wasNew,
          )
          recordFactOutcome(counts, 'patient_policy', outcome)
        })
      }
      return true
    } catch (e) {
      if (e instanceof LostOrgIngestLeaseError || isHarvestAbortError(e)) throw e
      console.error('CDR harvest nested patient_policy failed', {
        patientEhrId,
        error: serializeError(e),
      })
      counts.patient_policy.skipped++
      return false
    }
  }

  private async flushHarvestHeartbeat(
    run: CdrIngestionRun,
    counts: KindCounts,
    onHeartbeat?: () => Promise<void>,
  ): Promise<void> {
    let seen = 0
    let written = 0
    let skipped = 0
    for (const k of HARVEST_ORDER) {
      seen += counts[k].seen
      written += counts[k].created + counts[k].updated
      skipped += counts[k].skipped
    }
    await this.deps.dataSource.getRepository(CdrIngestionRun).update(run.id, {
      recordsSeen: seen,
      recordsWritten: written,
      recordsSkipped: skipped,
      updatedAt: new Date(),
    })
    if (onHeartbeat != null) {
      await onHeartbeat()
    }
  }

  private async harvestAppointmentTypeKind(
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
    heartbeat?: HarvestHeartbeat,
  ): Promise<void> {
    for await (const payload of this.iterateAppointmentTypes(org, client)) {
      counts.appointment_type.seen++
      await heartbeat?.tick()
      if (!practiceIdMatches(payload, org.ehrPracticeId!)) {
        counts.appointment_type.skipped++
        continue
      }

      const ehrRecordId = extractEhrRecordId(payload)
      const { hashVersion, hex } = hashForKind('appointment_type', payload)

      await this.deps.dataSource.transaction(async (manager) => {
        const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
          orgId: org.id,
          ehrSystem: org.ehrSystem!,
          ehrRecordKind: 'appointment_type',
          ehrRecordId,
          payloadHash: hex,
          hashVersion,
          rawPayload: payload,
          runId: run.id,
        })

        const outcome = await this.projectFactRow(
          manager,
          org,
          run,
          'appointment_type',
          payload,
          captureId,
          wasNew,
        )
        recordFactOutcome(counts, 'appointment_type', outcome)
      })
    }
  }

  private async *iterateAppointmentTypes(org: Org, client: SunoClient): AsyncIterable<unknown> {
    const links = await this.deps.dataSource.getRepository(LocationEhrLink).find({
      where: { orgId: org.id, ehrSystem: org.ehrSystem!, deactivatedAt: IsNull() },
      select: { ehrId: true },
    })
    const seen = new Set<string>()
    for (const link of links) {
      if (seen.has(link.ehrId)) continue
      seen.add(link.ehrId)
      const types = await client.listAppointmentTypesForClinic(link.ehrId)
      for (const t of types) {
        yield t
      }
    }
  }

  private async harvestVisitKind(
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
    mode: HarvestMode,
    harvestState: HarvestState,
    heartbeat?: HarvestHeartbeat,
  ): Promise<{
    windows: AppointmentWindowResult[]
    error?: unknown
  }> {
    const updatedSince = this.resolveUpdatedSince(mode, harvestState, 'visit')
    const now = new Date()

    if (mode === 'full') {
      const windows = computeAppointmentRangeWindows({
        fromMoment: getSunoAppointmentBackfillEarliestEpoch(),
        toMoment: now,
      })
      return this.harvestVisitWindows(org, run, client, counts, windows, undefined, heartbeat)
    }

    if (updatedSince != null) {
      return this.harvestVisitIncremental(org, run, client, counts, updatedSince, heartbeat)
    }

    const bootstrapFrom = new Date(
      now.getTime() - APPOINTMENT_WINDOW_MAX_DAYS * 24 * 60 * 60 * 1000,
    )
    return this.harvestVisitWindows(
      org,
      run,
      client,
      counts,
      [{ fromMoment: bootstrapFrom, toMoment: now, phase: 'forward' }],
      undefined,
      heartbeat,
    )
  }

  private async harvestVisitIncremental(
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
    updatedSince: Date,
    heartbeat?: HarvestHeartbeat,
  ): Promise<{ windows: AppointmentWindowResult[]; error?: unknown }> {
    let windowSeen = 0
    let windowWritten = 0
    try {
      for await (const payload of client.listAppointments({ updatedSince })) {
        counts.visit.seen++
        windowSeen++
        await heartbeat?.tick()
        if (!practiceIdMatches(payload, org.ehrPracticeId!)) {
          counts.visit.skipped++
          continue
        }

        const ehrRecordId = extractEhrRecordId(payload)
        const { hashVersion, hex } = hashForKind('visit', payload)

        await this.deps.dataSource.transaction(async (manager) => {
          const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
            orgId: org.id,
            ehrSystem: org.ehrSystem!,
            ehrRecordKind: 'visit',
            ehrRecordId,
            payloadHash: hex,
            hashVersion,
            rawPayload: payload,
            runId: run.id,
          })

          const outcome = await this.projectFactRow(
            manager,
            org,
            run,
            'visit',
            payload,
            captureId,
            wasNew,
          )
          if (outcome === 'created' || outcome === 'updated') {
            windowWritten++
          }
          recordFactOutcome(counts, 'visit', outcome)
        })
      }

      return {
        windows: [
          {
            from: updatedSince.toISOString(),
            to: new Date().toISOString(),
            phase: 'forward',
            seen: windowSeen,
            written: windowWritten,
            status: 'ok',
          },
        ],
      }
    } catch (e) {
      return {
        windows: [
          {
            from: updatedSince.toISOString(),
            to: new Date().toISOString(),
            phase: 'forward',
            seen: windowSeen,
            written: windowWritten,
            status: 'failed',
            error: serializeError(e),
          },
        ],
        error: e,
      }
    }
  }

  private async harvestVisitWindows(
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
    windows: AppointmentWindow[],
    onWindowSuccess?: (window: AppointmentWindow) => void,
    heartbeat?: HarvestHeartbeat,
  ): Promise<{ windows: AppointmentWindowResult[]; error?: unknown }> {
    const windowResults: AppointmentWindowResult[] = []
    let lastAttempt = { seen: 0, written: 0 }

    const bisect = await runWindowsWith503Bisect({
      windows,
      kind: 'appointment',
      bounds: (window) => ({ from: window.fromMoment, to: window.toMoment }),
      cloneWithBounds: (parent, from, to) => ({
        ...parent,
        fromMoment: from,
        toMoment: to,
      }),
      runWindow: async (window) => {
        lastAttempt = { seen: 0, written: 0 }
        for await (const payload of client.listAppointments({
          fromMoment: window.fromMoment,
          toMoment: window.toMoment,
        })) {
          counts.visit.seen++
          lastAttempt.seen++
          await heartbeat?.tick()
          if (!practiceIdMatches(payload, org.ehrPracticeId!)) {
            counts.visit.skipped++
            continue
          }

          const ehrRecordId = extractEhrRecordId(payload)
          const { hashVersion, hex } = hashForKind('visit', payload)

          await this.deps.dataSource.transaction(async (manager) => {
            const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
              orgId: org.id,
              ehrSystem: org.ehrSystem!,
              ehrRecordKind: 'visit',
              ehrRecordId,
              payloadHash: hex,
              hashVersion,
              rawPayload: payload,
              runId: run.id,
            })

            const outcome = await this.projectFactRow(
              manager,
              org,
              run,
              'visit',
              payload,
              captureId,
              wasNew,
            )
            if (outcome === 'created' || outcome === 'updated') {
              lastAttempt.written++
            }
            recordFactOutcome(counts, 'visit', outcome)
          })
        }

        onWindowSuccess?.(window)
        windowResults.push({
          from: window.fromMoment.toISOString(),
          to: window.toMoment.toISOString(),
          phase: window.phase,
          seen: lastAttempt.seen,
          written: lastAttempt.written,
          status: 'ok',
        })
      },
    })

    if (bisect.error instanceof LostOrgIngestLeaseError) throw bisect.error
    if (bisect.error != null && bisect.failedWindow != null) {
      windowResults.push({
        from: bisect.failedWindow.fromMoment.toISOString(),
        to: bisect.failedWindow.toMoment.toISOString(),
        phase: bisect.failedWindow.phase,
        seen: lastAttempt.seen,
        written: lastAttempt.written,
        status: 'failed',
        error: serializeError(bisect.error),
      })
      return { windows: windowResults, error: bisect.error }
    }
    if (bisect.error != null) {
      return { windows: windowResults, error: bisect.error }
    }
    return { windows: windowResults }
  }

  private async harvestSaleItemKind(
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
    mode: HarvestMode,
    harvestState: HarvestState,
    heartbeat?: HarvestHeartbeat,
  ): Promise<{ error?: unknown; skipped?: boolean }> {
    const connection = await this.deps.dataSource.getRepository(OrgEhrConnection).findOne({
      where: { orgId: org.id },
    })
    const hasFacts = await orgHasBillingFacts(this.deps.dataSource, org.id)
    if (
      shouldSkipSaleItemHarvest({
        billingIdsRemappedAt: connection?.billingIdsRemappedAt ?? null,
        hasBillingFacts: hasFacts,
      })
    ) {
      return { skipped: true }
    }

    const now = new Date()
    const epoch = getSunoAppointmentBackfillEarliestEpoch()
    const windows = computeAppointmentRangeWindows({
      fromMoment: epoch,
      toMoment: now,
      maxWindowDays: SALE_ITEM_WINDOW_MAX_DAYS,
    })

    const updatedSince =
      mode === 'incremental' ? this.resolveUpdatedSince(mode, harvestState, 'line_item') : undefined

    const bisect = await runWindowsWith503Bisect({
      windows,
      kind: 'sale_item',
      bounds: (window) => ({ from: window.fromMoment, to: window.toMoment }),
      cloneWithBounds: (parent, from, to) => ({
        ...parent,
        fromMoment: from,
        toMoment: to,
      }),
      runWindow: async (window) => {
        for await (const payload of client.listSaleItems({
          afterServiceDate: window.fromMoment,
          beforeServiceDate: window.toMoment,
          updatedSince,
        })) {
          counts.line_item.seen++
          await heartbeat?.tick()

          const ehrRecordId = extractEhrRecordId(payload)
          if (ehrRecordId == null) {
            counts.line_item.skipped++
            continue
          }

          const saleEhrId = isRecord(payload) ? sunoSaleIdToInvoiceEhrId(payload.sale) : null
          if (saleEhrId == null) {
            counts.line_item.skipped++
            continue
          }

          const { hashVersion, hex } = hashForKind('line_item', payload)

          await this.deps.dataSource.transaction(async (manager) => {
            const invoice = await manager.getRepository(CdrInvoice).findOne({
              where: {
                orgId: org.id,
                ehrSystem: org.ehrSystem!,
                ehrId: saleEhrId,
              },
            })
            if (invoice == null) {
              counts.line_item.skipped++
              return
            }

            const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
              orgId: org.id,
              ehrSystem: org.ehrSystem!,
              ehrRecordKind: 'line_item',
              ehrRecordId,
              payloadHash: hex,
              hashVersion,
              rawPayload: payload,
              runId: run.id,
            })

            // Fact upsert only when capture hash is new. Unchanged sale-items do not
            // re-project; existing rows stay null on returned/exchanged/delivered until
            // Suno changes the payload hash (do not bump SUNO_SALE_ITEM_V1_HASH_VERSION).
            if (!wasNew) {
              recordFactOutcome(counts, 'line_item', 'unchanged')
              return
            }

            const partial = projectCdrLineItemFromSunoSaleItemV1(payload)
            if (partial.ehrId == null) {
              counts.line_item.skipped++
              return
            }

            const { isNew: factIsNew, id: factId } = await this.upsertFact(
              manager,
              CdrLineItem,
              org.id,
              org.ehrSystem!,
              { ...partial, invoiceId: String(invoice.id) },
              captureId,
            )

            if (factIsNew && factId != null) {
              const resourceId = this.cdrAuditResourceId(factId)
              if (resourceId != null) {
                await this.auditHarvestCdrFact(org.id, run.actorUserId, {
                  action: CDR_AUDIT_ACTIONS.lineItem.create,
                  resourceType: 'cdr_line_item',
                  resourceId,
                  ehrId: partial.ehrId,
                })
              }
            }

            recordFactOutcome(counts, 'line_item', classifyFactOutcome(wasNew, factIsNew))
          })
        }
      },
    })

    if (bisect.error instanceof LostOrgIngestLeaseError) throw bisect.error
    if (bisect.error != null) return { error: bisect.error }
    return {}
  }

  private iteratorForKind(
    client: SunoClient,
    kind: HarvestKind,
    updatedSince?: Date,
  ): AsyncIterable<unknown> {
    switch (kind) {
      case 'clinic':
        return client.listClinics({ updatedSince })
      case 'ehr_user':
        return client.listUsers({ updatedSince })
      case 'tag':
        return client.listTags()
      case 'managed_care_plan':
        return client.listManagedCarePlans()
      case 'referral_source':
        return client.listReferralSources()
      case 'patient':
        return client.listPatients({ updatedSince })
      case 'patient_policy':
        return client.listInsurancePolicies({ updatedSince })
      case 'device':
        return client.listDevices({ updatedSince })
      default:
        return (async function* empty() {})()
    }
  }

  private async projectFactRow(
    manager: DataSource['manager'],
    org: Org,
    run: CdrIngestionRun,
    kind: HarvestKind,
    payload: unknown,
    captureId: string,
    wasNew: boolean,
  ): Promise<FactUpsertOutcome> {
    if (!wasNew) return 'unchanged'

    const ehrSystem = org.ehrSystem!

    switch (kind) {
      case 'clinic': {
        const partial = projectLocationFromSunoClinicV1(payload)
        const { location, link, isNew, deactivationTransition } = await this.upsertHarvestLocation(
          manager,
          org.id,
          ehrSystem,
          partial,
          captureId,
        )
        if (wasNew) {
          await this.auditHarvestLocation(
            org.id,
            run.actorUserId,
            location,
            link,
            isNew,
            deactivationTransition,
          )
        }
        return classifyFactOutcome(wasNew, isNew)
      }
      case 'ehr_user': {
        const partial = projectCdrEhrUserFromSunoV1(payload)
        const { isNew } = await this.upsertFact(
          manager,
          CdrEhrUser,
          org.id,
          ehrSystem,
          partial,
          captureId,
        )
        return classifyFactOutcome(wasNew, isNew)
      }
      case 'appointment_type': {
        const partial = projectCdrAppointmentTypeFromSunoV1(payload)
        if (partial.ehrId == null || partial.name == null) {
          console.warn('CDR harvest appointment_type skipped: missing ehr id or name')
          return false
        }
        const { isNew: factIsNew, id: factId } = await this.upsertFact(
          manager,
          CdrAppointmentType,
          org.id,
          ehrSystem,
          partial,
          captureId,
        )
        if (wasNew && factIsNew && factId != null) {
          const resourceId = this.cdrAuditResourceId(factId)
          if (resourceId != null) {
            await this.auditHarvestCdrFact(org.id, run.actorUserId, {
              action: CDR_AUDIT_ACTIONS.appointmentType.create,
              resourceType: 'cdr_appointment_type',
              resourceId,
              ehrId: partial.ehrId,
            })
          }
        }
        return classifyFactOutcome(wasNew, factIsNew)
      }
      case 'tag': {
        const partial = projectCdrTagFromSunoV1(payload)
        if (partial.ehrId == null || partial.name == null || partial.name.length === 0) {
          console.warn('CDR harvest tag skipped: missing ehr id or name')
          return false
        }
        const { isNew } = await this.upsertFact(
          manager,
          CdrTag,
          org.id,
          ehrSystem,
          partial,
          captureId,
        )
        return classifyFactOutcome(wasNew, isNew)
      }
      case 'managed_care_plan': {
        const partial = projectCdrManagedCarePlanFromSunoV1(payload)
        if (partial.ehrId == null || partial.name == null || partial.name.length === 0) {
          console.warn('CDR harvest managed_care_plan skipped: missing ehr id or name')
          return false
        }
        const { isNew } = await this.upsertFact(
          manager,
          CdrManagedCarePlan,
          org.id,
          ehrSystem,
          partial,
          captureId,
        )
        return classifyFactOutcome(wasNew, isNew)
      }
      case 'referral_source': {
        const partial = projectCdrReferralSourceFromSunoV1(payload)
        if (partial.ehrId == null || partial.name == null || partial.name.length === 0) {
          console.warn('CDR harvest referral_source skipped: missing ehr id or name')
          return false
        }
        const { isNew } = await this.upsertFact(
          manager,
          CdrReferralSource,
          org.id,
          ehrSystem,
          partial,
          captureId,
        )
        return classifyFactOutcome(wasNew, isNew)
      }
      case 'patient': {
        const partial = projectCdrPatientFromSunoV1(payload)
        const { isNew } = await this.upsertFact(
          manager,
          CdrPatient,
          org.id,
          ehrSystem,
          partial,
          captureId,
        )
        return classifyFactOutcome(wasNew, isNew)
      }
      case 'patient_policy': {
        const partial = projectCdrPatientPolicyFromSunoInsuranceV1(payload)
        if (partial.ehrId == null) {
          console.warn('CDR harvest patient_policy skipped: missing policy ehr id')
          return false
        }
        const patientEhrId = extractSunoPolicyPatientEhrId(payload)
        if (patientEhrId == null) {
          console.warn('CDR harvest patient_policy skipped: missing patient reference', {
            policyEhrId: partial.ehrId,
          })
          return false
        }
        const patient = await manager.getRepository(CdrPatient).findOne({
          where: { orgId: org.id, ehrSystem, ehrId: patientEhrId },
        })
        if (patient == null) {
          console.warn('CDR harvest patient_policy skipped: patient not in CDR', {
            policyEhrId: partial.ehrId,
            patientEhrId,
          })
          return false
        }
        ;(partial as Partial<CdrPatientPolicy>).patientId = patient.id
        const { isNew, id: factId } = await this.upsertFact(
          manager,
          CdrPatientPolicy,
          org.id,
          ehrSystem,
          partial,
          captureId,
        )
        if (wasNew && isNew && factId != null) {
          const resourceId = this.cdrAuditResourceId(factId)
          if (resourceId != null) {
            await this.auditHarvestCdrFact(org.id, run.actorUserId, {
              action: CDR_AUDIT_ACTIONS.patientPolicy.create,
              resourceType: 'cdr_patient_policy',
              resourceId,
              ehrId: partial.ehrId,
            })
          }
        }
        return classifyFactOutcome(wasNew, isNew)
      }
      case 'visit': {
        const partial = projectCdrVisitFromSunoAppointmentV1(payload)
        if (partial.ehrId == null) {
          console.warn('CDR harvest visit skipped: missing visit ehr id')
          return false
        }

        const patientEhrId = extractSunoAppointmentPatientEhrId(payload)
        if (patientEhrId == null) {
          console.warn('CDR harvest visit skipped: missing patient reference', {
            visitEhrId: partial.ehrId,
          })
          return 'skipped'
        }

        let patient = await manager.getRepository(CdrPatient).findOne({
          where: { orgId: org.id, ehrSystem, ehrId: patientEhrId },
        })
        if (patient == null && isRecord(payload) && isRecord(payload.patient)) {
          const embedded = payload.patient
          if (practiceIdMatches(embedded, org.ehrPracticeId!)) {
            const patientPartial = projectCdrPatientFromSunoV1(embedded)
            if (patientPartial.ehrId === patientEhrId) {
              await this.upsertFact(
                manager,
                CdrPatient,
                org.id,
                ehrSystem,
                patientPartial,
                captureId,
                { channel: 'api', onMissingT: 'skip' },
              )
              patient = await manager.getRepository(CdrPatient).findOne({
                where: { orgId: org.id, ehrSystem, ehrId: patientEhrId },
              })
            }
          }
        }
        if (patient == null) {
          console.warn('CDR harvest visit skipped: patient not in CDR', {
            visitEhrId: partial.ehrId,
            patientEhrId,
          })
          return 'skipped'
        }

        let locationId: number | null = null
        const clinicEhrId = extractSunoAppointmentClinicEhrId(payload)
        if (clinicEhrId != null) {
          let link = await findCdrPrimaryLocationLink(manager, org.id, ehrSystem, clinicEhrId)
          if (link == null && isRecord(payload) && isRecord(payload.clinic)) {
            const clinicPartial = projectLocationFromSunoClinicV1(payload.clinic)
            if (clinicPartial.ehrId === clinicEhrId) {
              const upserted = await this.upsertHarvestLocation(
                manager,
                org.id,
                ehrSystem,
                clinicPartial,
                captureId,
              )
              link = upserted.link
            }
          }
          locationId = link?.locationId ?? null
        }

        let providerEhrUserId: number | null = null
        const providerEhrId = extractSunoAppointmentProviderEhrId(payload)
        if (providerEhrId != null) {
          let provider = await manager.getRepository(CdrEhrUser).findOne({
            where: { orgId: org.id, ehrSystem, ehrId: providerEhrId },
          })
          if (provider == null && isRecord(payload) && isRecord(payload.staff_member)) {
            const providerPartial = projectCdrEhrUserFromSunoV1(payload.staff_member)
            if (providerPartial.ehrId === providerEhrId) {
              await this.upsertFact(
                manager,
                CdrEhrUser,
                org.id,
                ehrSystem,
                providerPartial,
                captureId,
              )
              provider = await manager.getRepository(CdrEhrUser).findOne({
                where: { orgId: org.id, ehrSystem, ehrId: providerEhrId },
              })
            }
          }
          providerEhrUserId = provider?.id ?? null
        }

        let appointmentTypeId: number | null = null
        const typeEhrId = extractSunoAppointmentTypeEhrId(payload)
        if (typeEhrId != null) {
          let appointmentType = await manager.getRepository(CdrAppointmentType).findOne({
            where: { orgId: org.id, ehrSystem, ehrId: typeEhrId },
          })
          if (appointmentType == null && isRecord(payload) && isRecord(payload.type)) {
            const typePartial = projectCdrAppointmentTypeFromSunoV1(payload.type)
            if (typePartial.ehrId === typeEhrId && typePartial.name != null) {
              await this.upsertFact(
                manager,
                CdrAppointmentType,
                org.id,
                ehrSystem,
                typePartial,
                captureId,
              )
              appointmentType = await manager.getRepository(CdrAppointmentType).findOne({
                where: { orgId: org.id, ehrSystem, ehrId: typeEhrId },
              })
            }
          }
          appointmentTypeId = appointmentType?.id ?? null
        }

        const { isNew: factIsNew, id: factId } = await this.upsertFact(
          manager,
          CdrVisit,
          org.id,
          ehrSystem,
          {
            ...partial,
            patientId: patient.id,
            locationId,
            providerEhrUserId,
            appointmentTypeId,
          },
          captureId,
          {
            derive: async (row) => ({
              visitAnchorDate: visitAnchorDateForRow(
                row,
                await this.locationTimeZone(manager, row.locationId),
              ),
            }),
          },
        )
        if (wasNew && factIsNew && factId != null && partial.ehrId != null) {
          const resourceId = this.cdrAuditResourceId(factId)
          if (resourceId != null) {
            await this.auditHarvestCdrFact(org.id, run.actorUserId, {
              action: CDR_AUDIT_ACTIONS.visit.create,
              resourceType: 'cdr_visit',
              resourceId,
              ehrId: partial.ehrId,
            })
          }
        }
        return classifyFactOutcome(wasNew, factIsNew)
      }
      case 'device':
      case 'line_item':
      case 'intake_submission':
      case 'noah_clinical':
        return false
    }
  }

  private async locationTimeZone(
    manager: DataSource['manager'],
    locationId: number | null | undefined,
  ): Promise<string | null> {
    if (locationId == null) return null
    const cached = this.locationTimeZoneById.get(locationId)
    if (cached !== undefined) return cached
    const location = await manager.getRepository(Location).findOne({
      where: { id: locationId },
      select: ['id', 'timeZone'],
    })
    const timeZone = location?.timeZone ?? null
    this.locationTimeZoneById.set(locationId, timeZone)
    return timeZone
  }

  private dualWrittenEntity(entity: EntityTarget<unknown>): DualWrittenEntity | null {
    if (entity === CdrPatient) return 'patient'
    if (entity === CdrVisit) return 'visit'
    if (entity === CdrLineItem) return 'line_item'
    return null
  }

  private async upsertFact<T extends ObjectLiteral>(
    manager: DataSource['manager'],
    entity: EntityTarget<T>,
    orgId: number,
    ehrSystem: number,
    partial: Partial<T> & { ehrId?: string | null },
    captureId: string,
    options?: {
      channel?: MergeChannel
      onMissingT?: MissingTPolicy
      derive?: (row: T) => Partial<T> | Promise<Partial<T>>
    },
  ): Promise<{ isNew: boolean; id: string | number | null }> {
    const repo = manager.getRepository(entity)
    let existing: T | null = null
    if (partial.ehrId != null) {
      existing = await repo.findOne({
        where: { orgId, ehrSystem, ehrId: partial.ehrId } as object,
      })
    }

    const dual = this.dualWrittenEntity(entity)
    if (dual != null) {
      return applyDualWrittenFact({
        manager,
        entity,
        dual,
        orgId,
        ehrSystem,
        existing,
        incoming: partial,
        captureId,
        channel: options?.channel ?? 'api',
        onMissingT: options?.onMissingT,
        derive: options?.derive,
      })
    }

    if (existing != null) {
      const partialToApply =
        entity === CdrPatientDevice
          ? (stripDeviceCsvOwnedKeys({ ...partial }) as Partial<T>)
          : ({ ...partial } as Partial<T>)
      if (entity === CdrAppointmentType) {
        const existingType = existing as unknown as CdrAppointmentType
        if (existingType.quiverAppointmentTypeKey != null) {
          delete (partialToApply as Partial<CdrAppointmentType>).quiverAppointmentTypeKey
        }
        if (existingType.payerChannel != null) {
          delete (partialToApply as Partial<CdrAppointmentType>).payerChannel
        }
      }
      if (entity === CdrEhrUser) {
        const existingUser = existing as unknown as CdrEhrUser
        if (existingUser.isProviderOverridden) {
          delete (partialToApply as Partial<CdrEhrUser>).isProvider
        }
      }
      Object.assign(existing, partialToApply, {
        orgId,
        ehrSystem,
        sourceCaptureId: captureId,
      })
      const saved = await repo.save(existing)
      const row = (Array.isArray(saved) ? saved[0]! : saved) as unknown as { id: string | number }
      return { isNew: false, id: row.id }
    }
    const createPartial =
      entity === CdrPatientDevice ? stripDeviceCsvOwnedKeys(partial as object) : (partial as object)
    const created = repo.create({
      ...createPartial,
      orgId,
      ehrSystem,
      sourceCaptureId: captureId,
    } as never)
    const saved = await repo.save(created)
    const row = (Array.isArray(saved) ? saved[0]! : saved) as unknown as { id: string | number }
    return { isNew: true, id: row.id }
  }

  private cdrAuditResourceId(id: string | number): number | null {
    const n = typeof id === 'number' ? id : parseInt(id, 10)
    return Number.isFinite(n) ? n : null
  }

  private async upsertHarvestLocation(
    manager: DataSource['manager'],
    orgId: number,
    ehrSystem: number,
    partial: SunoClinicProjection,
    captureId: string,
  ): Promise<{
    location: Location
    link: LocationEhrLink
    isNew: boolean
    deactivationTransition: boolean
  }> {
    if (partial.ehrId == null) {
      throw new Error('upsertHarvestLocation requires ehrId')
    }

    const linkRepo = manager.getRepository(LocationEhrLink)
    const locationRepo = manager.getRepository(Location)

    const existingLinks = await linkRepo.find({
      where: { orgId, ehrSystem, ehrId: partial.ehrId },
    })

    if (existingLinks.length > 0) {
      const primaryBefore = pickCdrPrimaryLocationLink(existingLinks)
      const wasActive = primaryBefore?.deactivatedAt == null
      let savedPrimary: LocationEhrLink | null = null
      for (const existingLink of existingLinks) {
        existingLink.sourceCaptureId = captureId
        existingLink.ehrName = partial.ehrName
        existingLink.ehrUpdatedAt = partial.ehrUpdatedAt
        existingLink.ehrCreatedAt = partial.ehrCreatedAt
        if ('ehrDeactivatedAt' in partial) {
          existingLink.deactivatedAt = partial.ehrDeactivatedAt ?? null
        }
        const savedLink = await linkRepo.save(existingLink)
        const row = Array.isArray(savedLink) ? savedLink[0]! : savedLink
        if (primaryBefore != null && row.id === primaryBefore.id) {
          savedPrimary = row
        }
      }
      const link =
        savedPrimary ??
        (await findCdrPrimaryLocationLink(manager, orgId, ehrSystem, partial.ehrId)) ??
        existingLinks[0]!

      const location = await locationRepo.findOneByOrFail({ id: link.locationId })
      const deactivationTransition = wasActive && link.deactivatedAt != null
      return { location, link, isNew: false, deactivationTransition }
    }

    const createdLocation = locationRepo.create({
      orgId,
      name: partial.name,
      type: 'physical',
      addressLine1: partial.addressLine1,
      addressLine2: partial.addressLine2,
      city: partial.city,
      state: partial.state,
      country: partial.country,
      postalCode: partial.postalCode,
      phone: partial.phone,
      phoneExt: partial.phoneExt,
      phoneType: partial.phoneType,
      email: partial.email,
      deactivatedAt: partial.ehrDeactivatedAt ?? null,
    })
    const savedLocation = await locationRepo.save(createdLocation)
    const location = Array.isArray(savedLocation) ? savedLocation[0]! : savedLocation

    const createdLink = linkRepo.create({
      orgId,
      locationId: location.id,
      ehrSystem,
      ehrId: partial.ehrId,
      sourceCaptureId: captureId,
      ehrName: partial.ehrName,
      ehrUpdatedAt: partial.ehrUpdatedAt,
      ehrCreatedAt: partial.ehrCreatedAt,
      deactivatedAt: partial.ehrDeactivatedAt ?? null,
      isCdrPrimary: true,
    })
    const savedLink = await linkRepo.save(createdLink)
    const link = Array.isArray(savedLink) ? savedLink[0]! : savedLink

    return { location, link, isNew: true, deactivationTransition: false }
  }

  private async auditHarvestCdrFact(
    orgId: number,
    actorUserId: number | null,
    params: {
      action: string
      resourceType: string
      resourceId: number
      ehrId: string
    },
  ): Promise<void> {
    await appendAuditEvent(this.deps.dataSource, {
      action: params.action,
      actorUserId,
      actorOrgId: orgId,
      effectiveOrgId: orgId,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      details: {
        ehrId: params.ehrId,
        source: 'harvest',
      },
      ipAddress: '127.0.0.1',
      requestPath: '/internal/cdr-harvest',
      requestMethod: 'POST',
    })
  }

  private async auditHarvestLocation(
    orgId: number,
    actorUserId: number | null,
    location: Location,
    link: LocationEhrLink,
    isNew: boolean,
    deactivationTransition: boolean,
  ): Promise<void> {
    const action = isNew
      ? 'LOCATION_CREATED'
      : deactivationTransition
        ? 'LOCATION_DEACTIVATED'
        : 'LOCATION_UPDATED'
    await appendAuditEvent(this.deps.dataSource, {
      action,
      actorUserId,
      actorOrgId: orgId,
      effectiveOrgId: orgId,
      resourceType: 'location',
      resourceId: location.id,
      details: {
        slug: location.slug,
        ehrSystem: link.ehrSystem,
        ehrId: link.ehrId,
        locationEhrLinkSlug: link.slug,
        source: 'harvest',
      },
      ipAddress: '127.0.0.1',
      requestPath: '/internal/cdr-harvest',
      requestMethod: 'POST',
    })
  }
}

export { HARVEST_ORDER }
