import { requireNoahEsEhrSystem } from '@quiver/types'
import type { DataSource, EntityManager } from 'typeorm'
import { IsNull } from 'typeorm'
import { projectNoahEsStoredAction } from '../../cdr/adapters/noahEs/noahEsActionProject'
import type { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import type { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientDevice } from '../../entities/CdrPatientDevice'
import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import { CdrVisit } from '../../entities/CdrVisit'
import type { Org } from '../../entities/Org'
import { supersedePriorNoahEsCaptures, upsertCdrSourceCapture } from '../cdr/CdrCaptureUpsert'
import { pickKbMeasureToMove } from '../cdr/noahEsKbMeasureMove'
import { measureLookupEhrSystem, upsertMeasureRow } from '../cdr/noahClinicalUpsert'
import { readNoahEsActionDataType, upsertNoahEsActionLocator } from './noahEsActionLocator'
import { capNoahEsPayload, hashNoahEsCapture } from './noahEsCapturePayload'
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
  const hashed = hashNoahEsCapture(capped.value)
  const noahEs = requireNoahEsEhrSystem().code
  try {
    return await input.dataSource.transaction(async (manager) => {
      const capture = await upsertCdrSourceCapture(manager, {
        orgId: input.org.id,
        ehrSystem: noahEs,
        ehrRecordKind: 'patient_action',
        ehrRecordId: actionId,
        payloadHash: hashed.hex,
        hashVersion: hashed.hashVersion,
        rawPayload: capped.value,
        omittedPaths: capped.omittedPaths,
        runId: input.run.id,
        restoreCurrentPayload: true,
      })
      await upsertNoahEsActionLocator(manager, {
        orgId: input.org.id,
        actionId,
        patientId: patient.id,
        sessionId,
        dataType: readNoahEsActionDataType(capped.value),
      })
      const projected = projectNoahEsStoredAction(capped.value)
      if (projected.kind !== 'measure') {
        await supersedePriorNoahEsCaptures(manager, {
          orgId: input.org.id,
          ehrSystem: noahEs,
          ehrRecordKind: 'patient_action',
          ehrRecordId: actionId,
          keepCaptureId: capture.captureId,
        })
        return 'capture_only'
      }
      if (input.moveKbMeasure) {
        await moveKbMeasureIfNeeded(manager, {
          org: input.org,
          patient,
          projected,
        })
      }
      const visits = await manager.getRepository(CdrVisit).find({
        where: { orgId: input.org.id, patientId: patient.id },
      })
      const devices = await manager.getRepository(CdrPatientDevice).find({
        where: { orgId: input.org.id, patientId: patient.id },
      })
      await upsertMeasureRow({
        dataSource: input.dataSource,
        manager,
        org: input.org,
        run: input.run,
        patient,
        measureResult: projected.measure,
        visits,
        devicesForMeasures: devices,
        auditSource: input.moveKbMeasure ? 'noah_es_harvest' : 'noah_es_event',
        clinicalSource: 'noah_es_api',
        prewrittenCapture: capture,
        ehrSessionId: sessionId,
      })
      await supersedePriorNoahEsCaptures(manager, {
        orgId: input.org.id,
        ehrSystem: noahEs,
        ehrRecordKind: 'patient_action',
        ehrRecordId: actionId,
        keepCaptureId: capture.captureId,
      })
      return 'measure'
    })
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
  row.ehrId = actionGuid
  await manager.getRepository(CdrPatientMeasure).save(row)
}

function noteOmitted(counts: NoahEsHarvestCounts, paths: readonly string[]): void {
  for (const path of paths) {
    counts.fieldsOmitted[path] = (counts.fieldsOmitted[path] ?? 0) + 1
  }
}
