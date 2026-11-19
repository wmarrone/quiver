import { isNoahOnlyPatient, NOAH_ES_EHR_CODE } from '../cdr/activePatient'
import type { DataSource, EntityManager } from 'typeorm'
import { IsNull } from 'typeorm'
import { projectNoahEsStoredAction } from '../../cdr/adapters/noahEs/noahEsActionProject'
import type { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientDevice } from '../../entities/CdrPatientDevice'
import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import { CdrVisit } from '../../entities/CdrVisit'
import type { Org } from '../../entities/Org'
import { supersedePriorNoahEsCaptures } from '../cdr/CdrCaptureUpsert'
import { placeNoahEsCapture } from './noahEsCurrentCapture'
import { pickKbMeasureToMove } from '../cdr/noahEsKbMeasureMove'
import { measureLookupEhrSystem, upsertMeasureRow } from '../cdr/noahClinicalUpsert'
import { readNoahEsActionDataType, upsertNoahEsActionLocator } from './noahEsActionLocator'
import { placeLocatorForTombstonedAction } from './noahEsLifecycleWriter'
import {
  noteCommittedRejections,
  storedParseRejection,
} from '../../cdr/adapters/noahEs/noahParseRejection'
import { capNoahEsPayload, hashNoahEsCapture, hashRefusedCapture } from './noahEsCapturePayload'
import type { NoahEsHarvestCounts } from './noahEsHarvestLoop'

export type NoahEsActionWriteResult = 'measure' | 'capture_only' | 'failed'

/**
 * Capture and projection in one transaction.
 * `moveKbMeasure` is harvest only. The event path passes false and does not
 * load a Knowledge Base move or a new rank merge beyond what the shared upsert does
 * for an existing row. Event callers must not pass true.
 */
export async function writeNoahEsAction(input: {
  dataSource: DataSource
  org: Org
  run: CdrIngestionRun
  patient: CdrPatient | null
  actionId: string
  body: unknown
  counts: NoahEsHarvestCounts
  sessionId: string | null
  moveKbMeasure: boolean
}): Promise<NoahEsActionWriteResult> {
  if (input.patient == null) return 'failed'
  const actionId = input.actionId.trim().toLowerCase()
  if (actionId.length === 0) return 'failed'
  const patient = input.patient
  const sessionId = input.sessionId?.trim().toLowerCase() || null
  const capped = capNoahEsPayload(input.body)
  noteOmitted(input.counts, capped.omittedPaths)
  const refused = capped.refusedJson != null
  const hashed = refused ? hashRefusedCapture(capped.refusedJson!) : hashNoahEsCapture(capped.value)
  const noahEs = NOAH_ES_EHR_CODE
  try {
    const committed = await input.dataSource.transaction(async (manager) => {
      const projected = refused
        ? { kind: 'capture_only' as const, rejections: [] }
        : projectNoahEsStoredAction(capped.value)
      const rejections = [...capped.rejections, ...projected.rejections]
      const capture = await placeNoahEsCapture(manager, {
        refused,
        orgId: input.org.id,
        ehrSystem: noahEs,
        ehrRecordKind: 'patient_action',
        ehrRecordId: actionId,
        payloadHash: hashed.hex,
        hashVersion: hashed.hashVersion,
        rawPayload: refused ? null : capped.value,
        omittedPaths: capped.omittedPaths,
        parseRejections: rejections.map(storedParseRejection),
        runId: input.run.id,
      })
      const locked = (await manager.query(
        `SELECT id, ehr_system AS ehrSystem, noah_deleted_at AS noahDeletedAt,
                noah_merged_into_patient_id AS noahMergedIntoPatientId
           FROM cdr_patient WHERE id = ? FOR SHARE`,
        [patient.id],
      )) as Array<{
        id: number
        ehrSystem: number | null
        noahDeletedAt: Date | null
        noahMergedIntoPatientId: number | null
      }>
      let holder = locked[0] ?? null
      if (holder != null && isNoahOnlyPatient(holder) && holder.noahMergedIntoPatientId != null) {
        const hop = (await manager.query(
          `SELECT id, ehr_system AS ehrSystem, noah_deleted_at AS noahDeletedAt,
                  noah_merged_into_patient_id AS noahMergedIntoPatientId
             FROM cdr_patient WHERE id = ? FOR SHARE`,
          [holder.noahMergedIntoPatientId],
        )) as typeof locked
        if (hop[0] != null) holder = hop[0]
      }
      const targetId = holder?.id ?? patient.id
      const dataType = readNoahEsActionDataType(capped.value)
      const tombstoned = await placeLocatorForTombstonedAction(manager, {
        orgId: input.org.id,
        actionId,
        patientId: targetId,
        sessionId,
        dataType,
      })
      if (!tombstoned) {
        await upsertNoahEsActionLocator(manager, {
          orgId: input.org.id,
          actionId,
          patientId: targetId,
          sessionId,
          dataType,
        })
      }
      const targetPatient =
        targetId === patient.id
          ? patient
          : await manager.getRepository(CdrPatient).findOneByOrFail({ id: targetId })
      const noahOnlyDeleted =
        holder != null && isNoahOnlyPatient(holder) && holder.noahDeletedAt != null
      if (projected.kind !== 'measure' || tombstoned || noahOnlyDeleted) {
        if (!refused) {
          await supersedePriorNoahEsCaptures(manager, {
            orgId: input.org.id,
            ehrSystem: noahEs,
            ehrRecordKind: 'patient_action',
            ehrRecordId: actionId,
            keepCaptureId: capture.captureId,
          })
        }
        return {
          result: 'capture_only' as const,
          captureId: capture.captureId,
          slug: capture.slug,
          wasNew: capture.wasNew,
          rejections,
        }
      }
      if (input.moveKbMeasure) {
        await moveKbMeasureIfNeeded(manager, {
          org: input.org,
          patient: targetPatient,
          projected,
        })
      }
      const visits = await manager.getRepository(CdrVisit).find({
        where: { orgId: input.org.id, patientId: targetPatient.id },
      })
      const devices = await manager.getRepository(CdrPatientDevice).find({
        where: { orgId: input.org.id, patientId: targetPatient.id },
      })
      await upsertMeasureRow({
        dataSource: input.dataSource,
        manager,
        org: input.org,
        run: input.run,
        patient: targetPatient,
        measureResult: projected.measure,
        visits,
        devicesForMeasures: devices,
        auditSource: input.moveKbMeasure ? 'noah_es_harvest' : 'noah_es_event',
        clinicalSource: 'noah_es_api',
        prewrittenCapture: capture,
        ehrSessionId: sessionId,
      })
      if (!refused) {
        await supersedePriorNoahEsCaptures(manager, {
          orgId: input.org.id,
          ehrSystem: noahEs,
          ehrRecordKind: 'patient_action',
          ehrRecordId: actionId,
          keepCaptureId: capture.captureId,
        })
      }
      return {
        result: 'measure' as const,
        captureId: capture.captureId,
        slug: capture.slug,
        wasNew: capture.wasNew,
        rejections,
      }
    })
    noteCommittedRejections({
      wasNew: committed.wasNew,
      orgId: input.org.id,
      captureSlug: committed.slug ?? committed.captureId,
      rejections: committed.rejections,
      counts: input.counts,
    })
    return committed.result
  } catch (err) {
    console.error('NOAH ES action write failed', err instanceof Error ? err.name : 'error')
    return 'failed'
  }
}

async function moveKbMeasureIfNeeded(
  manager: EntityManager,
  input: {
    org: Org
    patient: CdrPatient
    projected: Extract<ReturnType<typeof projectNoahEsStoredAction>, { kind: 'measure' }>
  },
): Promise<void> {
  const actionGuid = input.projected.measure.partial.ehrId
  const existing = await manager.getRepository(CdrPatientMeasure).findOne({
    where: {
      orgId: input.org.id,
      ehrSystem: measureLookupEhrSystem(input.patient, input.org),
      ehrId: actionGuid,
    },
  })
  if (existing != null) return
  const rows = await manager.getRepository(CdrPatientMeasure).find({
    where: {
      orgId: input.org.id,
      patientId: input.patient.id,
      typeCode: input.projected.measure.partial.typeCode,
      deactivatedAt: IsNull(),
    },
  })
  const picked = pickKbMeasureToMove(rows, {
    observedAt: input.projected.measure.observedAt,
    data: input.projected.measure.partial.data,
  })
  if (picked == null || picked.ehrId == null || picked.ehrId === actionGuid) return
  const row = rows.find((candidate) => candidate.ehrId === picked.ehrId)
  if (row == null) return
  await manager.getRepository(CdrPatientMeasure).update({ id: row.id }, { ehrId: actionGuid })
}

function noteOmitted(counts: NoahEsHarvestCounts, paths: readonly string[]): void {
  for (const path of paths) {
    counts.fieldsOmitted[path] = (counts.fieldsOmitted[path] ?? 0) + 1
  }
}
