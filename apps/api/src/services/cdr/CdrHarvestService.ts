import type { DataSource, EntityTarget, ObjectLiteral } from 'typeorm'
import { CDR_IMPORT_MECHANISM_BY_KEY, EHR_SYSTEM_BY_CODE } from '@quiver/types'
import {
  SunoClient,
  hashSunoClinicV1Payload,
  hashSunoEhrUserV1Payload,
  hashSunoInsurancePolicyV1Payload,
  hashSunoPatientV1Payload,
  isRecord,
  projectCdrEhrUserFromSunoV1,
  projectLocationFromSunoClinicV1,
  extractSunoPolicyPatientEhrId,
  projectCdrPatientFromSunoV1,
  projectCdrPatientPolicyFromSunoInsuranceV1,
} from '../../cdr/adapters/suno'
import { CdrEhrUser } from '../../entities/CdrEhrUser'
import { Location } from '../../entities/Location'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientPolicy } from '../../entities/CdrPatientPolicy'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import {
  getSunoApiBaseUrl,
  getSunoApiMaxRetries,
  getSunoApiPageDelayMs,
  getSunoApiRateLimitMaxRetries,
} from '../../config/env'
import { assertOrgEligibleForCdrWrite } from '../cdrAccess'
import { getOrgEhrBearerToken } from './OrgEhrSecretWriter'
import { upsertCdrSourceCapture } from './CdrCaptureUpsert'
import { harvestKindErrorFromException } from './harvestKindError'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import type { SecretsLoader } from '../secrets/SecretsLoader'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'

export type HarvestKind = 'clinic' | 'ehr_user' | 'patient' | 'patient_policy'

export type KindCounts = Record<HarvestKind, { seen: number; written: number; skipped: number }>

const HARVEST_ORDER: readonly HarvestKind[] = ['clinic', 'ehr_user', 'patient', 'patient_policy']

function emptyKindCounts(): KindCounts {
  return {
    clinic: { seen: 0, written: 0, skipped: 0 },
    ehr_user: { seen: 0, written: 0, skipped: 0 },
    patient: { seen: 0, written: 0, skipped: 0 },
    patient_policy: { seen: 0, written: 0, skipped: 0 },
  }
}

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

type HashResult = { hashVersion: number; hex: string }

function hashForKind(kind: HarvestKind, payload: unknown): HashResult {
  switch (kind) {
    case 'clinic':
      return hashSunoClinicV1Payload(payload)
    case 'ehr_user':
      return hashSunoEhrUserV1Payload(payload)
    case 'patient':
      return hashSunoPatientV1Payload(payload)
    case 'patient_policy':
      return hashSunoInsurancePolicyV1Payload(payload)
  }
}

export type CdrHarvestServiceDeps = {
  dataSource: DataSource
  secrets: SecretsLoader
  secretsManagerClient: SecretsManagerClient
  createSunoClient?: (token: string) => SunoClient
}

export class CdrHarvestService {
  constructor(private readonly deps: CdrHarvestServiceDeps) {}

  async runHarvest(orgId: number, actorUserId: number | null): Promise<{ runSlug: string }> {
    await assertOrgEligibleForCdrWrite(this.deps.dataSource, orgId)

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
    const run = runRepo.create({
      orgId,
      ehrSystem: org.ehrSystem,
      importMechanism: CDR_IMPORT_MECHANISM_BY_KEY.get('api_harvest')!.code,
      sourceRef: 'suno-on-demand',
      actorUserId,
      startedAt: new Date(),
      status: 'running',
    })
    await runRepo.save(run)

    void this.executeHarvestBackground(org, connection, run).catch((err) => {
      console.error('CDR harvest background failed', err)
    })

    return { runSlug: run.slug }
  }

  private async executeHarvestBackground(
    org: Org,
    connection: OrgEhrConnection,
    run: CdrIngestionRun,
  ): Promise<void> {
    const counts = emptyKindCounts()
    let totalSeen = 0
    let totalWritten = 0
    let totalSkipped = 0
    const kindErrors: ReturnType<typeof harvestKindErrorFromException>[] = []

    try {
      const token = await getOrgEhrBearerToken(this.deps.secrets, connection.bearerTokenSecretArn, {
        forceRefresh: true,
      })
      const client =
        this.deps.createSunoClient?.(token) ??
        new SunoClient({
          baseUrl: getSunoApiBaseUrl(),
          token,
          maxRetries: getSunoApiMaxRetries(),
          maxRateLimitRetries: getSunoApiRateLimitMaxRetries(),
          pageDelayMs: getSunoApiPageDelayMs(),
        })

      for (const kind of HARVEST_ORDER) {
        try {
          await this.harvestKind(org, run, client, kind, counts)
        } catch (e) {
          const kindError = harvestKindErrorFromException(kind, e)
          kindErrors.push(kindError)
          console.error('CDR harvest kind failed', kindError)
        }
      }

      for (const k of HARVEST_ORDER) {
        totalSeen += counts[k].seen
        totalWritten += counts[k].written
        totalSkipped += counts[k].skipped
      }

      const anyWritten = totalWritten > 0
      const anyFailed = kindErrors.length > 0
      const status = anyFailed ? (anyWritten ? 'partial' : 'failed') : 'succeeded'

      await this.deps.dataSource.transaction(async (manager) => {
        await manager.getRepository(CdrIngestionRun).update(run.id, {
          finishedAt: new Date(),
          status,
          recordsSeen: totalSeen,
          recordsWritten: totalWritten,
          recordsSkipped: totalSkipped,
          errorsSummary: {
            records_seen_by_kind: Object.fromEntries(HARVEST_ORDER.map((k) => [k, counts[k].seen])),
            records_written_by_kind: Object.fromEntries(
              HARVEST_ORDER.map((k) => [k, counts[k].written]),
            ),
            records_skipped_by_kind: Object.fromEntries(
              HARVEST_ORDER.map((k) => [k, counts[k].skipped]),
            ),
            kind_errors: kindErrors,
          },
        })

        await manager.getRepository(OrgEhrConnection).update(connection.id, {
          lastSyncAt: new Date(),
          lastSyncRunId: run.id,
          lastSyncStatus: status,
        })
      })
    } catch (e) {
      await this.deps.dataSource.getRepository(CdrIngestionRun).update(run.id, {
        finishedAt: new Date(),
        status: 'failed',
        errorsSummary: {
          fatal: e instanceof Error ? e.message : String(e),
          records_seen_by_kind: Object.fromEntries(HARVEST_ORDER.map((k) => [k, counts[k].seen])),
        },
      })
      await this.deps.dataSource.getRepository(OrgEhrConnection).update(connection.id, {
        lastSyncAt: new Date(),
        lastSyncRunId: run.id,
        lastSyncStatus: 'failed',
      })
    }
  }

  private async harvestKind(
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    kind: HarvestKind,
    counts: KindCounts,
  ): Promise<void> {
    const iterator = this.iteratorForKind(client, kind)
    for await (const payload of iterator) {
      counts[kind].seen++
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

        const saved = await this.projectFactRow(manager, org, run, kind, payload, captureId, wasNew)
        if (saved && wasNew) {
          counts[kind].written++
        }
      })
    }
  }

  private iteratorForKind(client: SunoClient, kind: HarvestKind): AsyncIterable<unknown> {
    switch (kind) {
      case 'clinic':
        return client.listClinics()
      case 'ehr_user':
        return client.listUsers()
      case 'patient':
        return client.listPatients()
      case 'patient_policy':
        return client.listInsurancePolicies()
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
  ): Promise<boolean> {
    const ehrSystem = org.ehrSystem!

    switch (kind) {
      case 'clinic': {
        const partial = projectLocationFromSunoClinicV1(payload)
        const { location, isNew, deactivationTransition } = await this.upsertHarvestLocation(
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
            isNew,
            deactivationTransition,
          )
        }
        return true
      }
      case 'ehr_user': {
        const partial = projectCdrEhrUserFromSunoV1(payload)
        await this.upsertFact(manager, CdrEhrUser, org.id, ehrSystem, partial, captureId)
        return true
      }
      case 'patient': {
        const partial = projectCdrPatientFromSunoV1(payload)
        await this.upsertFact(manager, CdrPatient, org.id, ehrSystem, partial, captureId)
        return true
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
              )
              patient = await manager.getRepository(CdrPatient).findOne({
                where: { orgId: org.id, ehrSystem, ehrId: patientEhrId },
              })
            }
          }
        }
        if (patient == null) {
          console.warn('CDR harvest patient_policy skipped: patient not in CDR', {
            policyEhrId: partial.ehrId,
            patientEhrId,
          })
          return false
        }
        ;(partial as Partial<CdrPatientPolicy>).patientId = patient.id
        await this.upsertFact(manager, CdrPatientPolicy, org.id, ehrSystem, partial, captureId)
        return true
      }
    }
  }

  private async upsertFact<T extends ObjectLiteral>(
    manager: DataSource['manager'],
    entity: EntityTarget<T>,
    orgId: number,
    ehrSystem: number,
    partial: Partial<T> & { ehrId?: string | null },
    captureId: string,
  ): Promise<void> {
    const repo = manager.getRepository(entity)
    let existing: T | null = null
    if (partial.ehrId != null) {
      existing = await repo.findOne({
        where: { orgId, ehrSystem, ehrId: partial.ehrId } as object,
      })
    }

    if (existing != null) {
      Object.assign(existing, partial, {
        orgId,
        ehrSystem,
        sourceCaptureId: captureId,
      })
      await repo.save(existing)
    } else {
      const created = repo.create({
        ...(partial as object),
        orgId,
        ehrSystem,
        sourceCaptureId: captureId,
      } as never)
      await repo.save(created)
    }
  }

  private async upsertHarvestLocation(
    manager: DataSource['manager'],
    orgId: number,
    ehrSystem: number,
    partial: Partial<Location>,
    captureId: string,
  ): Promise<{ location: Location; isNew: boolean; deactivationTransition: boolean }> {
    const repo = manager.getRepository(Location)
    let existing: Location | null = null
    if (partial.ehrId != null) {
      existing = await repo.findOne({
        where: { orgId, ehrSystem, ehrId: partial.ehrId },
      })
    }

    if (existing != null) {
      const wasActive = existing.deactivatedAt == null
      Object.assign(existing, partial, {
        orgId,
        ehrSystem,
        sourceCaptureId: captureId,
      })
      const saved = await repo.save(existing)
      const row = Array.isArray(saved) ? saved[0]! : saved
      const deactivationTransition = wasActive && row.deactivatedAt != null
      return { location: row, isNew: false, deactivationTransition }
    }

    // Suno harvest rows mint a brand-new `location` with `type = 'physical'`.
    // The projection layer (`projectLocationFromSunoClinicV1`) is responsible
    // for setting `country`; we do not override it here.
    const created = repo.create({
      ...(partial as object),
      orgId,
      ehrSystem,
      sourceCaptureId: captureId,
      type: 'physical',
    } as never)
    const saved = await repo.save(created)
    const row = Array.isArray(saved) ? saved[0]! : saved
    return { location: row, isNew: true, deactivationTransition: false }
  }

  private async auditHarvestLocation(
    orgId: number,
    actorUserId: number | null,
    location: Location,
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
        ehrSystem: location.ehrSystem,
        ehrId: location.ehrId,
        source: 'harvest',
      },
      ipAddress: '127.0.0.1',
      requestPath: '/internal/cdr-harvest',
      requestMethod: 'POST',
    })
  }
}

export function ehrKeyForOrg(org: Org): string {
  if (org.ehrSystem == null) return 'unknown'
  return EHR_SYSTEM_BY_CODE.get(org.ehrSystem)?.key ?? 'unknown'
}
