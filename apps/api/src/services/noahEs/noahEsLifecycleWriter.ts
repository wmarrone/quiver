import type { DataSource, QueryRunner } from 'typeorm'
import {
  NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
  appendNoahEsAuditFailOpen,
} from './noahEsAuditFailureLog'
import { noahEsLifecyclePatientAudits } from './noahEsPatientAudit'
import { isNoahOnlyPatient, noahOnlyPatientColumnSql } from '../cdr/activePatient'
import { noahSideMeasureOnLocatorSql } from '../cdr/activeMeasure'

/**
 * Single writer for Noah lifecycle columns and both tombstone tables.
 * `noah_guid`, `merged_into_guid`, `action_id`, `merge_survivor_guid`, and
 * `reference_ids_json` are EHR identifiers, the same PHI-adjacent class as
 * `noah_es_event.resource_id`. Soft-deleted rows are kept indefinitely.
 */

const NOAH_SIDE_SOURCES = ['noah_es_api', 'noah_kb_export', 'suno_api'] as const

export const NOAH_LIFECYCLE_OUTCOMES = [
  'patient_deleted',
  'already_deleted',
  'delete_pending',
  'merged_source_deleted',
  'patient_merged',
  'merge_rekeyed',
  'merge_target_only',
  'merge_unknown',
  'merge_parties_missing',
  'merge_cycle',
  'stale_merge',
  'already_merged',
  'guid_reuse',
  'action_deleted',
  'action_delete_pending',
  'already_removed',
  'field_requirements_logged',
] as const

export type NoahLifecycleOutcome = (typeof NOAH_LIFECYCLE_OUTCOMES)[number]

export type LifecycleApplyResult = {
  outcome: NoahLifecycleOutcome
  changed: boolean
  movedActions: number
  movedMeasures: number
  measureKeptOnSource: number
  patientIds: number[]
}

type PatientRow = {
  id: number
  ehrSystem: number | null
  ehrId: string | null
  noahPatientGuid: string | null
  noahDeletedAt: Date | null
  noahMergedIntoPatientId: number | null
  sourceCaptureId: string
}

type GuidTombstoneRow = {
  id: string
  kind: 'deleted' | 'merged'
  mergedIntoGuid: string | null
  patientId: number | null
  transmissionAt: Date | null
  createdAt: Date
}

type ActionTombstoneRow = {
  id: string
  transmissionAt: Date | null
  createdAt: Date
}

function empty(
  outcome: NoahLifecycleOutcome,
  changed = false,
  patientIds: number[] = [],
): LifecycleApplyResult {
  return { outcome, changed, movedActions: 0, movedMeasures: 0, measureKeptOnSource: 0, patientIds }
}

export function noticeIsStrictlyNewer(notice: Date | null, stored: Date | null): boolean {
  if (notice == null) return false
  if (stored == null) return true
  return notice.getTime() > stored.getTime()
}

function guidOf(value: string): string {
  return value.trim().toLowerCase()
}

function asDate(value: unknown): Date | null {
  if (value == null) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value !== 'string' || value.trim().length === 0) return null
  const iso = value.includes('T') ? value.trim() : value.trim().replace(' ', 'T')
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`
  const parsed = new Date(zoned)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function eventInstant(transmissionAt: Date | null, createdAt: Date): Date {
  return transmissionAt ?? createdAt
}

export function logNoahEsGuidReuse(target: string, eventId: string): void {
  console.error(`[noah-es] guid reuse target=${target} eventId=${eventId}`)
}

/** Noah sent another merge for a patient Quiver already merged. No guid. */
export function logNoahEsMergeDisagreement(target: string, eventId: string): void {
  console.error(`[noah-es] merge disagreement target=${target} eventId=${eventId}`)
}

async function withRunner<T>(
  dataSource: DataSource,
  body: (qr: QueryRunner) => Promise<T>,
): Promise<T> {
  const qr = dataSource.createQueryRunner()
  await qr.connect()
  await qr.startTransaction()
  try {
    const result = await body(qr)
    await qr.commitTransaction()
    return result
  } catch (err) {
    await qr.rollbackTransaction()
    throw err
  } finally {
    await qr.release()
  }
}

async function auditChange(
  dataSource: DataSource,
  input: { orgId: number; connectionId: number; eventId: string },
  result: LifecycleApplyResult,
): Promise<void> {
  if (!result.changed) return
  const details: Record<string, unknown> = { outcome: result.outcome, eventId: input.eventId }
  if (result.movedActions > 0 || result.movedMeasures > 0 || result.measureKeptOnSource > 0) {
    details.movedActions = result.movedActions
    details.movedMeasures = result.movedMeasures
    details.measureKeptOnSource = result.measureKeptOnSource
  }
  await appendNoahEsAuditFailOpen(dataSource, {
    phrase: NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
    event: {
      action: 'noah_es.lifecycle.apply',
      actorUserId: null,
      actorOrgId: input.orgId,
      effectiveOrgId: input.orgId,
      resourceType: 'noah_es_connection',
      resourceId: input.connectionId,
      details,
      ipAddress: '',
    },
    outcome: result.outcome,
    noahEsEventId: input.eventId,
  })
  for (const event of noahEsLifecyclePatientAudits({
    orgId: input.orgId,
    eventId: input.eventId,
    outcome: result.outcome,
    patientIds: result.patientIds,
    movedActions: result.movedActions,
    movedMeasures: result.movedMeasures,
    measureKeptOnSource: result.measureKeptOnSource,
  })) {
    await appendNoahEsAuditFailOpen(dataSource, {
      phrase: NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
      event,
      outcome: result.outcome,
      noahEsEventId: input.eventId,
    })
  }
}

function logGuidReuse(target: string, eventId: string): void {
  logNoahEsGuidReuse(target, eventId)
}

function mapPatient(row: PatientRow): PatientRow {
  return {
    ...row,
    id: Number(row.id),
    noahMergedIntoPatientId:
      row.noahMergedIntoPatientId == null ? null : Number(row.noahMergedIntoPatientId),
    noahDeletedAt: asDate(row.noahDeletedAt),
  }
}

/**
 * Read hop ids without locking, then lock patients and those hops once,
 * in ascending id order.
 */
async function lockPatientSet(
  qr: QueryRunner,
  orgId: number,
  guids: string[],
): Promise<PatientRow[]> {
  const preview = await selectPatients(qr, orgId, guids, [], false)
  const seen = new Set(preview.map((row) => row.id))
  const hopIds = [
    ...new Set(
      preview
        .map((row) => row.noahMergedIntoPatientId)
        .filter((id): id is number => id != null && !seen.has(id)),
    ),
  ].sort((a, b) => a - b)
  const rows = await selectPatients(qr, orgId, guids, hopIds, true)
  const locked = new Set(rows.map((row) => row.id))
  const missing = rows.some(
    (row) => row.noahMergedIntoPatientId != null && !locked.has(row.noahMergedIntoPatientId),
  )
  if (missing) throw new Error('noah patient lock did not converge')
  return rows
}

async function selectPatients(
  qr: QueryRunner,
  orgId: number,
  guids: string[],
  hopIds: number[],
  lock: boolean,
): Promise<PatientRow[]> {
  const guidMarks = guids.map(() => '?').join(', ')
  const hopClause = hopIds.length === 0 ? '' : ` OR id IN (${hopIds.map(() => '?').join(', ')})`
  const rows = (await qr.query(
    `SELECT id, ehr_system AS ehrSystem, ehr_id AS ehrId, noah_patient_guid AS noahPatientGuid,
            noah_deleted_at AS noahDeletedAt, noah_merged_into_patient_id AS noahMergedIntoPatientId,
            source_capture_id AS sourceCaptureId
       FROM cdr_patient
      WHERE org_id = ?
        AND (noah_patient_guid IN (${guidMarks}) OR (${noahOnlyPatientColumnSql('cdr_patient')} AND ehr_id IN (${guidMarks})))${hopClause}
      ORDER BY id${lock ? ' FOR UPDATE' : ''}`,
    [orgId, ...guids, ...guids, ...hopIds],
  )) as PatientRow[]
  return rows.map(mapPatient)
}

function mapGuidTomb(row: GuidTombstoneRow & { noahGuid?: string }): GuidTombstoneRow {
  return {
    id: row.id,
    kind: row.kind,
    mergedIntoGuid: row.mergedIntoGuid,
    patientId: row.patientId == null ? null : Number(row.patientId),
    transmissionAt: asDate(row.transmissionAt),
    createdAt: asDate(row.createdAt) ?? new Date(),
  }
}

/** Tombstones lock after patients, in ascending guid order, in one statement. */
async function lockGuidTombstones(
  qr: QueryRunner,
  orgId: number,
  guids: string[],
): Promise<Map<string, GuidTombstoneRow>> {
  const sorted = [...new Set(guids)].sort()
  const found = new Map<string, GuidTombstoneRow>()
  if (sorted.length === 0) return found
  const marks = sorted.map(() => '?').join(', ')
  const rows = (await qr.query(
    `SELECT noah_guid AS noahGuid, id, kind, merged_into_guid AS mergedIntoGuid,
            patient_id AS patientId, transmission_at AS transmissionAt, created_at AS createdAt
       FROM noah_es_guid_tombstone
      WHERE org_id = ? AND noah_guid IN (${marks})
      ORDER BY noah_guid
      FOR UPDATE`,
    [orgId, ...sorted],
  )) as Array<GuidTombstoneRow & { noahGuid: string }>
  for (const row of rows) {
    found.set(guidOf(row.noahGuid), mapGuidTomb(row))
  }
  return found
}

async function insertGuidTombstone(
  qr: QueryRunner,
  input: {
    orgId: number
    guid: string
    kind: 'deleted' | 'merged'
    mergedIntoGuid: string | null
    patientId: number | null
    transmissionAt: Date | null
  },
): Promise<Date> {
  await qr.query(
    `INSERT INTO noah_es_guid_tombstone
       (org_id, noah_guid, kind, merged_into_guid, patient_id, transmission_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`,
    [
      input.orgId,
      input.guid,
      input.kind,
      input.mergedIntoGuid,
      input.patientId,
      input.transmissionAt,
    ],
  )
  const rows = (await qr.query(
    `SELECT event_at AS eventAt FROM noah_es_guid_tombstone WHERE org_id = ? AND noah_guid = ?`,
    [input.orgId, input.guid],
  )) as Array<{ eventAt: Date | string }>
  return asDate(rows[0]?.eventAt) ?? input.transmissionAt ?? new Date()
}

async function deactivateLinkedMeasures(
  qr: QueryRunner,
  input: { orgId: number; patientId: number; actionId: string | null; at: Date },
): Promise<number> {
  const actionClause = input.actionId == null ? '' : 'AND l.action_id = ?'
  const params: unknown[] = [input.at, input.orgId, input.patientId, ...NOAH_SIDE_SOURCES]
  if (input.actionId != null) params.push(input.actionId)
  const result = (await qr.query(
    `UPDATE cdr_patient_measure m
        SET m.deactivated_at = ?
      WHERE m.org_id = ?
        AND m.patient_id = ?
        AND m.deactivated_at IS NULL
        AND m.noah_source IN (?, ?, ?)
        AND EXISTS (
          SELECT 1 FROM noah_es_action_locator l
          WHERE l.org_id = m.org_id
            AND l.patient_id = m.patient_id
            ${actionClause}
            AND ${noahSideMeasureOnLocatorSql('m', 'l')}
        )`,
    params,
  )) as { affectedRows?: number }
  return result.affectedRows ?? 0
}

export async function readDeletedGuidTombstone(
  dataSource: DataSource,
  orgId: number,
  guid: string,
): Promise<{ kind: 'deleted' | 'merged' } | null> {
  const rows = (await dataSource.query(
    `SELECT kind FROM noah_es_guid_tombstone WHERE org_id = ? AND noah_guid = ? AND kind IN ('deleted', 'merged')`,
    [orgId, guidOf(guid)],
  )) as Array<{ kind: 'deleted' | 'merged' }>
  return rows[0] ?? null
}

export async function applyPatientDeleted(
  dataSource: DataSource,
  input: {
    orgId: number
    connectionId: number
    eventId: string
    guid: string
    transmissionAt: Date | null
    target?: string
  },
): Promise<LifecycleApplyResult> {
  const guid = guidOf(input.guid)
  const result = await withRunner(dataSource, async (qr) => {
    const patients = await lockPatientSet(qr, input.orgId, [guid])
    const tombs = await lockGuidTombstones(qr, input.orgId, [guid])
    const tomb = tombs.get(guid) ?? null
    const patient = patientForGuid(patients, guid)
    if (tomb?.kind === 'merged') return empty('merged_source_deleted')
    if (tomb?.kind === 'deleted') {
      if (patient != null && patient.noahDeletedAt == null) {
        const at = eventInstant(tomb.transmissionAt, tomb.createdAt)
        await qr.query(
          `UPDATE noah_es_guid_tombstone
              SET patient_id = ?
            WHERE org_id = ? AND noah_guid = ? AND patient_id IS NULL`,
          [patient.id, input.orgId, guid],
        )
        const updated = (await qr.query(
          `UPDATE cdr_patient SET noah_deleted_at = ? WHERE id = ? AND noah_deleted_at IS NULL`,
          [at, patient.id],
        )) as { affectedRows?: number }
        await qr.query(
          `UPDATE noah_es_action_locator
              SET removed_at = ?
            WHERE org_id = ? AND patient_id = ? AND removed_at IS NULL`,
          [at, input.orgId, patient.id],
        )
        await deactivateLinkedMeasures(qr, {
          orgId: input.orgId,
          patientId: patient.id,
          actionId: null,
          at,
        })
        return empty('patient_deleted', (updated.affectedRows ?? 0) > 0, [patient.id])
      }
      return empty('already_deleted')
    }
    if (patient == null) {
      await insertGuidTombstone(qr, {
        orgId: input.orgId,
        guid,
        kind: 'deleted',
        mergedIntoGuid: null,
        patientId: null,
        transmissionAt: input.transmissionAt,
      })
      return empty('delete_pending', true)
    }
    const at = await insertGuidTombstone(qr, {
      orgId: input.orgId,
      guid,
      kind: 'deleted',
      mergedIntoGuid: null,
      patientId: patient.id,
      transmissionAt: input.transmissionAt,
    })
    const updated = (await qr.query(
      `UPDATE cdr_patient SET noah_deleted_at = ? WHERE id = ? AND noah_deleted_at IS NULL`,
      [at, patient.id],
    )) as { affectedRows?: number }
    await qr.query(
      `UPDATE noah_es_action_locator
          SET removed_at = ?
        WHERE org_id = ? AND patient_id = ? AND removed_at IS NULL`,
      [at, input.orgId, patient.id],
    )
    await deactivateLinkedMeasures(qr, {
      orgId: input.orgId,
      patientId: patient.id,
      actionId: null,
      at,
    })
    return empty('patient_deleted', (updated.affectedRows ?? 0) > 0, [patient.id])
  })
  await auditChange(dataSource, input, result)
  return result
}

function patientForGuid(rows: PatientRow[], guid: string): PatientRow | null {
  return (
    rows.find((row) => row.noahPatientGuid?.toLowerCase() === guid) ??
    rows.find((row) => isNoahOnlyPatient(row) && row.ehrId?.toLowerCase() === guid) ??
    null
  )
}

async function storeSourceMergedTomb(
  qr: QueryRunner,
  input: { orgId: number; transmissionAt: Date | null },
  sourceGuid: string,
  mergedIntoGuid: string,
  patientId: number | null,
  existing: GuidTombstoneRow | null,
): Promise<boolean> {
  if (existing == null) {
    await insertGuidTombstone(qr, {
      orgId: input.orgId,
      guid: sourceGuid,
      kind: 'merged',
      mergedIntoGuid,
      patientId,
      transmissionAt: input.transmissionAt,
    })
    return true
  }
  const updated = (await qr.query(
    `UPDATE noah_es_guid_tombstone
        SET kind = 'merged', merged_into_guid = ?, patient_id = ?, transmission_at = ?
      WHERE org_id = ? AND noah_guid = ?
        AND (transmission_at IS NULL OR transmission_at < ?)`,
    [
      mergedIntoGuid,
      patientId,
      input.transmissionAt,
      input.orgId,
      sourceGuid,
      input.transmissionAt,
    ],
  )) as { affectedRows?: number }
  return (updated.affectedRows ?? 0) > 0
}

export async function applyPatientMerged(
  dataSource: DataSource,
  input: {
    orgId: number
    connectionId: number
    eventId: string
    sourceGuid: string
    survivorGuid: string
    transmissionAt: Date | null
    target?: string
  },
): Promise<LifecycleApplyResult> {
  const sourceGuid = guidOf(input.sourceGuid)
  const survivorGuid = guidOf(input.survivorGuid)
  if (sourceGuid === survivorGuid) return empty('merge_cycle')
  const result = await withRunner(dataSource, async (qr) => {
    const rows = await lockPatientSet(qr, input.orgId, [sourceGuid, survivorGuid])
    const tombs = await lockGuidTombstones(qr, input.orgId, [sourceGuid, survivorGuid])
    const sourceTomb = tombs.get(sourceGuid) ?? null
    const survivorTomb = tombs.get(survivorGuid) ?? null
    const source = patientForGuid(rows, sourceGuid)
    let survivor = patientForGuid(rows, survivorGuid)
    if (survivor?.noahMergedIntoPatientId != null) {
      const hop = rows.find((row) => row.id === survivor?.noahMergedIntoPatientId)
      if (hop != null) survivor = hop
    }
    if (source != null && survivor != null && source.id === survivor.id) return empty('merge_cycle')
    if (
      sourceTomb != null &&
      !noticeIsStrictlyNewer(input.transmissionAt, sourceTomb.transmissionAt)
    ) {
      return empty('stale_merge')
    }
    if (sourceTomb?.kind === 'merged') {
      const existingSurvivor =
        sourceTomb.mergedIntoGuid != null ? guidOf(sourceTomb.mergedIntoGuid) : null
      const resolvedSurvivor =
        survivor?.noahPatientGuid != null ? guidOf(survivor.noahPatientGuid) : survivorGuid
      if (existingSurvivor !== survivorGuid && existingSurvivor !== resolvedSurvivor) {
        logNoahEsMergeDisagreement(input.target ?? 'api', input.eventId)
      }
      return empty('already_merged')
    }
    if (source == null && survivor == null) {
      const changed = await storeSourceMergedTomb(
        qr,
        input,
        sourceGuid,
        survivorGuid,
        null,
        sourceTomb,
      )
      return empty('merge_unknown', changed)
    }
    if (source == null && survivor != null) {
      const changed = await storeSourceMergedTomb(
        qr,
        input,
        sourceGuid,
        survivor.noahPatientGuid ?? survivorGuid,
        null,
        sourceTomb,
      )
      return empty('merge_target_only', changed)
    }
    if (source != null && survivor == null) {
      if (survivorTomb?.kind === 'deleted') {
        logGuidReuse(input.target ?? 'api', input.eventId)
        return empty('guid_reuse')
      }
      return rekeySource(qr, input, source, sourceGuid, survivorGuid)
    }
    return mergeBoth(
      qr,
      input,
      source!,
      survivor!,
      sourceGuid,
      survivorGuid,
      sourceTomb,
      survivorTomb,
    )
  })
  await auditChange(dataSource, input, result)
  return result
}

async function rekeySource(
  qr: QueryRunner,
  input: { orgId: number; transmissionAt: Date | null },
  source: PatientRow,
  sourceGuid: string,
  survivorGuid: string,
): Promise<LifecycleApplyResult> {
  const noahOnly = isNoahOnlyPatient(source)
  const rekeyEhr = noahOnly && source.ehrId?.toLowerCase() === sourceGuid
  await qr.query('SAVEPOINT noah_rekey')
  try {
    const updated = (
      rekeyEhr
        ? await qr.query(
            `UPDATE cdr_patient
                SET noah_patient_guid = ?, ehr_id = ?
              WHERE id = ? AND noah_patient_guid = ?`,
            [survivorGuid, survivorGuid, source.id, sourceGuid],
          )
        : await qr.query(
            `UPDATE cdr_patient
                SET noah_patient_guid = ?
              WHERE id = ? AND noah_patient_guid = ?`,
            [survivorGuid, source.id, sourceGuid],
          )
    ) as { affectedRows?: number }
    if ((updated.affectedRows ?? 0) === 0) {
      await qr.query('ROLLBACK TO SAVEPOINT noah_rekey')
      return empty('stale_merge')
    }
    if (rekeyEhr) {
      await qr.query(
        `UPDATE cdr_source_capture SET ehr_record_id = ? WHERE id = ? AND org_id = ?`,
        [survivorGuid, source.sourceCaptureId, input.orgId],
      )
    }
    await qr.query('RELEASE SAVEPOINT noah_rekey')
  } catch (err) {
    await qr.query('ROLLBACK TO SAVEPOINT noah_rekey')
    const again = await lockPatientSet(qr, input.orgId, [survivorGuid])
    const survivor = patientForGuid(again, survivorGuid)
    if (survivor == null) throw err
    return mergeBoth(qr, input, source, survivor, sourceGuid, survivorGuid, null, null)
  }
  await insertGuidTombstone(qr, {
    orgId: input.orgId,
    guid: sourceGuid,
    kind: 'merged',
    mergedIntoGuid: survivorGuid,
    patientId: source.id,
    transmissionAt: input.transmissionAt,
  })
  return empty('merge_rekeyed', true, [source.id])
}

async function mergeBoth(
  qr: QueryRunner,
  input: { orgId: number; transmissionAt: Date | null },
  source: PatientRow,
  survivor: PatientRow,
  sourceGuid: string,
  survivorGuid: string,
  sourceTomb: GuidTombstoneRow | null,
  survivorTomb: GuidTombstoneRow | null,
): Promise<LifecycleApplyResult> {
  const survivorGuidStored = survivor.noahPatientGuid ?? survivorGuid
  if (sourceTomb == null) {
    await insertGuidTombstone(qr, {
      orgId: input.orgId,
      guid: sourceGuid,
      kind: 'merged',
      mergedIntoGuid: survivorGuidStored,
      patientId: source.id,
      transmissionAt: input.transmissionAt,
    })
  } else {
    await qr.query(
      `UPDATE noah_es_guid_tombstone
          SET kind = 'merged', merged_into_guid = ?, patient_id = ?, transmission_at = ?
        WHERE org_id = ? AND noah_guid = ? AND kind = 'deleted'`,
      [survivorGuidStored, source.id, input.transmissionAt, input.orgId, sourceGuid],
    )
  }
  await qr.query(
    `UPDATE noah_es_guid_tombstone
        SET merged_into_guid = ?
      WHERE org_id = ? AND merged_into_guid = ?`,
    [survivorGuidStored, input.orgId, sourceGuid],
  )
  const noahOnly = isNoahOnlyPatient(source)
  if (noahOnly && source.noahDeletedAt != null) {
    await qr.query(
      `UPDATE cdr_patient
          SET noah_deleted_at = NULL, noah_merged_into_patient_id = ?, noah_patient_guid = NULL
        WHERE id = ? AND noah_deleted_at IS NOT NULL AND noah_merged_into_patient_id IS NULL`,
      [survivor.id, source.id],
    )
  } else if (noahOnly) {
    await qr.query(
      `UPDATE cdr_patient
          SET noah_merged_into_patient_id = ?, noah_patient_guid = NULL
        WHERE id = ? AND noah_merged_into_patient_id IS NULL`,
      [survivor.id, source.id],
    )
  } else if (source.noahDeletedAt != null) {
    await qr.query(
      `UPDATE cdr_patient
          SET noah_deleted_at = NULL, noah_patient_guid = NULL
        WHERE id = ? AND noah_deleted_at IS NOT NULL AND noah_merged_into_patient_id IS NULL`,
      [source.id],
    )
  } else {
    await qr.query(
      `UPDATE cdr_patient SET noah_patient_guid = NULL WHERE id = ? AND noah_patient_guid IS NOT NULL`,
      [source.id],
    )
  }
  await qr.query(
    `UPDATE cdr_patient
        SET noah_merged_into_patient_id = ?
      WHERE noah_merged_into_patient_id = ? AND ${noahOnlyPatientColumnSql('cdr_patient')}`,
    [survivor.id, source.id],
  )
  const sourceLocators = (await qr.query(
    `SELECT id FROM noah_es_action_locator WHERE org_id = ? AND patient_id = ?`,
    [input.orgId, source.id],
  )) as Array<{ id: number | string }>
  const sourceLocatorIds = sourceLocators.map((row) => Number(row.id))
  const survivorDeleted = survivor.noahDeletedAt != null || survivorTomb?.kind === 'deleted'
  const marks = sourceLocatorIds.map(() => '?').join(', ')
  if (sourceLocatorIds.length > 0 && survivorDeleted) {
    const at = survivorTomb
      ? eventInstant(survivorTomb.transmissionAt, survivorTomb.createdAt)
      : (survivor.noahDeletedAt ?? new Date())
    await qr.query(
      `UPDATE noah_es_action_locator l
          SET l.removed_at = ?
        WHERE l.org_id = ? AND l.id IN (${marks}) AND l.removed_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM noah_es_action_tombstone t
            WHERE t.org_id = l.org_id AND t.action_id = l.action_id
          )`,
      [at, input.orgId, ...sourceLocatorIds],
    )
    await deactivateLinkedMeasures(qr, {
      orgId: input.orgId,
      patientId: source.id,
      actionId: null,
      at,
    })
  }
  const movedLocators = (await qr.query(
    `UPDATE noah_es_action_locator SET patient_id = ? WHERE org_id = ? AND patient_id = ?`,
    [survivor.id, input.orgId, source.id],
  )) as { affectedRows?: number }
  if (sourceLocatorIds.length > 0 && sourceTomb?.kind === 'deleted' && !survivorDeleted) {
    await qr.query(
      `UPDATE noah_es_action_locator l
          SET l.removed_at = NULL
        WHERE l.org_id = ? AND l.id IN (${marks}) AND l.removed_at IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM noah_es_action_tombstone t
            WHERE t.org_id = l.org_id AND t.action_id = l.action_id
          )`,
      [input.orgId, ...sourceLocatorIds],
    )
    await qr.query(
      `UPDATE cdr_patient_measure m
          SET m.deactivated_at = NULL
        WHERE m.org_id = ? AND m.patient_id = ? AND m.deactivated_at IS NOT NULL
          AND m.noah_source IN (?, ?, ?)
          AND EXISTS (
            SELECT 1 FROM noah_es_action_locator l
            WHERE l.org_id = m.org_id AND l.id IN (${marks}) AND l.removed_at IS NULL
              AND ${noahSideMeasureOnLocatorSql('m', 'l')}
              AND NOT EXISTS (
                SELECT 1 FROM noah_es_action_tombstone t
                WHERE t.org_id = l.org_id AND t.action_id = l.action_id
              )
          )`,
      [input.orgId, source.id, ...NOAH_SIDE_SOURCES, ...sourceLocatorIds],
    )
  }
  const kept = (await qr.query(
    `SELECT COUNT(*) AS n
       FROM cdr_patient_measure m
      WHERE m.org_id = ? AND m.patient_id = ?
        AND m.noah_source IN (?, ?, ?)
        AND m.ehr_session_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM cdr_patient_measure b
          WHERE b.org_id = m.org_id AND b.patient_id = ?
            AND b.deactivated_at IS NULL
            AND b.ehr_session_id = m.ehr_session_id
            AND b.type_code = m.type_code
        )`,
    [input.orgId, source.id, ...NOAH_SIDE_SOURCES, survivor.id],
  )) as Array<{ n: number | string }>
  const movedMeasures = (await qr.query(
    `UPDATE cdr_patient_measure m
        SET m.patient_id = ?
      WHERE m.org_id = ? AND m.patient_id = ?
        AND m.noah_source IN (?, ?, ?)
        AND (
          m.ehr_session_id IS NULL
          OR NOT EXISTS (
            SELECT 1 FROM (
              SELECT org_id, patient_id, deactivated_at, ehr_session_id, type_code
                FROM cdr_patient_measure
            ) b
            WHERE b.org_id = m.org_id AND b.patient_id = ?
              AND b.deactivated_at IS NULL
              AND b.ehr_session_id = m.ehr_session_id
              AND b.type_code = m.type_code
          )
        )
        AND EXISTS (
          SELECT 1 FROM noah_es_action_locator l
          WHERE l.org_id = m.org_id AND l.patient_id = ? AND ${noahSideMeasureOnLocatorSql('m', 'l')}
        )`,
    [survivor.id, input.orgId, source.id, ...NOAH_SIDE_SOURCES, survivor.id, survivor.id],
  )) as { affectedRows?: number }
  return {
    outcome: 'patient_merged',
    changed: true,
    movedActions: movedLocators.affectedRows ?? 0,
    movedMeasures: movedMeasures.affectedRows ?? 0,
    measureKeptOnSource: Number(kept[0]?.n ?? 0),
    patientIds: [source.id, survivor.id],
  }
}

export async function applyActionDeleted(
  dataSource: DataSource,
  input: {
    orgId: number
    connectionId: number
    eventId: string
    actionId: string
    transmissionAt: Date | null
  },
): Promise<LifecycleApplyResult> {
  const actionId = guidOf(input.actionId)
  const result = await withRunner(dataSource, async (qr) => {
    const existing = (await qr.query(
      `SELECT id, transmission_at AS transmissionAt, created_at AS createdAt
         FROM noah_es_action_tombstone
        WHERE org_id = ? AND action_id = ?
        FOR UPDATE`,
      [input.orgId, actionId],
    )) as ActionTombstoneRow[]
    const tomb = mapActionTomb(existing[0])
    if (tomb != null && !noticeIsStrictlyNewer(input.transmissionAt, tomb.transmissionAt)) {
      return empty('already_removed')
    }
    if (tomb == null) {
      await qr.query(
        `INSERT INTO noah_es_action_tombstone (org_id, action_id, transmission_at) VALUES (?, ?, ?)`,
        [input.orgId, actionId, input.transmissionAt],
      )
    }
    const stored = (await qr.query(
      `SELECT transmission_at AS transmissionAt, created_at AS createdAt
         FROM noah_es_action_tombstone WHERE org_id = ? AND action_id = ?`,
      [input.orgId, actionId],
    )) as ActionTombstoneRow[]
    const storedTomb = mapActionTomb(stored[0])
    const at = eventInstant(storedTomb?.transmissionAt ?? null, storedTomb?.createdAt ?? new Date())
    const updated = (await qr.query(
      `UPDATE noah_es_action_locator
          SET removed_at = ?
        WHERE org_id = ? AND action_id = ? AND removed_at IS NULL`,
      [at, input.orgId, actionId],
    )) as { affectedRows?: number }
    const locators = (await qr.query(
      `SELECT patient_id AS patientId FROM noah_es_action_locator WHERE org_id = ? AND action_id = ?`,
      [input.orgId, actionId],
    )) as Array<{ patientId: number }>
    if (locators.length === 0) return empty('action_delete_pending', true)
    for (const locator of locators) {
      await deactivateLinkedMeasures(qr, {
        orgId: input.orgId,
        patientId: locator.patientId,
        actionId,
        at,
      })
    }
    return empty(
      'action_deleted',
      (updated.affectedRows ?? 0) > 0 || tomb == null,
      locators.map((locator) => Number(locator.patientId)),
    )
  })
  await auditChange(dataSource, input, result)
  return result
}

function mapActionTomb(row: ActionTombstoneRow | undefined): ActionTombstoneRow | null {
  if (row == null) return null
  return {
    ...row,
    transmissionAt: asDate(row.transmissionAt),
    createdAt: asDate(row.createdAt) ?? new Date(),
  }
}

/** BH-50C-9. A create after an action tombstone stores the locator already removed. */
export async function placeLocatorForTombstonedAction(
  qr: { query: QueryRunner['query'] },
  input: {
    orgId: number
    actionId: string
    patientId: number
    sessionId: string | null
    dataType: number | null
  },
): Promise<boolean> {
  const actionId = guidOf(input.actionId)
  const tombs = (await qr.query(
    `SELECT transmission_at AS transmissionAt, created_at AS createdAt
       FROM noah_es_action_tombstone WHERE org_id = ? AND action_id = ? FOR SHARE`,
    [input.orgId, actionId],
  )) as ActionTombstoneRow[]
  const tomb = mapActionTomb(tombs[0])
  if (tomb == null) return false
  const at = eventInstant(tomb.transmissionAt, tomb.createdAt)
  await qr.query(
    `INSERT INTO noah_es_action_locator
       (org_id, action_id, patient_id, session_id, data_type, removed_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       patient_id = IF(removed_at IS NULL, VALUES(patient_id), patient_id),
       removed_at = IF(removed_at IS NULL, VALUES(removed_at), removed_at)`,
    [input.orgId, actionId, input.patientId, input.sessionId, input.dataType, at],
  )
  return true
}

export async function stampNoahPatientGuidUsing(
  executor: { query: QueryRunner['query'] },
  input: { orgId: number; patientId: number; guid: string },
): Promise<boolean> {
  const guid = guidOf(input.guid)
  const tombs = (await executor.query(
    `SELECT kind FROM noah_es_guid_tombstone WHERE org_id = ? AND noah_guid = ? FOR SHARE`,
    [input.orgId, guid],
  )) as Array<{ kind: string }>
  if (tombs[0]?.kind === 'deleted' || tombs[0]?.kind === 'merged') return false
  const result = (await executor.query(
    `UPDATE cdr_patient
        SET noah_patient_guid = ?
      WHERE id = ? AND org_id = ?
        AND noah_patient_guid IS NULL
        AND noah_deleted_at IS NULL
        AND noah_merged_into_patient_id IS NULL`,
    [guid, input.patientId, input.orgId],
  )) as { affectedRows?: number }
  return (result.affectedRows ?? 0) > 0
}

export async function stampNoahPatientGuid(
  dataSource: DataSource,
  input: { orgId: number; patientId: number; guid: string },
): Promise<boolean> {
  return withRunner(dataSource, (qr) => stampNoahPatientGuidUsing(qr, input))
}
