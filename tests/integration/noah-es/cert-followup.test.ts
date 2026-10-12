import { expect, it, vi } from 'vitest'
import { generateSlug, requireNoahEsEhrSystem } from '@quiver/types'
import { AppDataSource } from '@api-src/db/data-source'
import { CdrIngestionRun } from '@api-src/entities/CdrIngestionRun'
import { CdrPatient } from '@api-src/entities/CdrPatient'
import { CdrPatientMeasure } from '@api-src/entities/CdrPatientMeasure'
import { CdrSourceCapture } from '@api-src/entities/CdrSourceCapture'
import { NoahEsActionLocator } from '@api-src/entities/NoahEsActionLocator'
import { NoahEsConnection } from '@api-src/entities/NoahEsConnection'
import { NoahEsEvent } from '@api-src/entities/NoahEsEvent'
import { Org } from '@api-src/entities/Org'
import { activePatientSql, resolveChartPatient } from '@api-src/services/cdr/activePatient'
import { listNoahDeletedRows } from '@api-src/services/cdr/noahDeletedRead'
import { forEachCandidatePage } from '@api-src/services/marketing/loadCandidateGraphs'
import { NoahEsHarvestService } from '@api-src/services/noahEs/NoahEsHarvestService'
import { emptyNoahEsHarvestCounts } from '@api-src/services/noahEs/noahEsHarvestLoop'
import { handleNoahEsActionDeleted } from '@api-src/services/noahEs/noahEsActionDeleted'
import { handleNoahEsPatientDeleted } from '@api-src/services/noahEs/noahEsPatientDeleted'
import { handleNoahEsPatientMerged } from '@api-src/services/noahEs/noahEsPatientMerged'
import {
  applyActionDeleted,
  applyPatientDeleted,
  applyPatientMerged,
  placeLocatorForTombstonedAction,
  requeueMergePartiesMissing,
  stampNoahPatientGuid,
} from '@api-src/services/noahEs/noahEsLifecycleWriter'
import type { NoahEsEvent } from '@api-src/entities/NoahEsEvent'
import { writeNoahEsAction } from '@api-src/services/noahEs/noahEsActionWrite'
import { NoahKbExportPatientResolver } from '@api-src/cdr/adapters/suno/noahKbExportPatientResolve'
import { resolveSubjectPatientId } from '@api-src/services/workflows/workflowAssignmentService'
import { describeDb } from '../setup'

const NOAH = requireNoahEsEhrSystem().code
const WHEN = new Date('2026-10-04T12:00:00.000Z')
const EARLIER = new Date('2026-10-03T12:00:00.000Z')
const LATER = new Date('2026-10-05T12:00:00.000Z')

async function makeOrg(): Promise<Org> {
  const org = new Org()
  org.name = `NOAH cert ${generateSlug()}`
  org.type = 2
  org.isHipaaCe = true
  org.deactivatedAt = null
  org.ehrSystem = 1
  org.ehrPracticeId = generateSlug()
  return AppDataSource.getRepository(Org).save(org)
}

async function makeConnection(orgId: number): Promise<NoahEsConnection> {
  const row = new NoahEsConnection()
  row.orgId = orgId
  row.operatorStatus = 'connected_full'
  row.deactivatedAt = null
  return AppDataSource.getRepository(NoahEsConnection).save(row)
}

async function makeCapture(
  orgId: number,
  kind: string,
  recordId: string,
): Promise<CdrSourceCapture> {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.ehrSystem = NOAH
  run.importMechanism = 2
  run.sourceRef = 'noah-es-event-drain'
  run.startedAt = new Date()
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = NOAH
  cap.ehrRecordKind = kind
  cap.ehrRecordId = recordId
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = { id: recordId }
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  return AppDataSource.getRepository(CdrSourceCapture).save(cap)
}

async function makePatient(
  orgId: number,
  input: { guid: string; ehrSystem: number; ehrId: string },
): Promise<CdrPatient> {
  const capture = await makeCapture(orgId, 'patient', input.ehrId)
  const patient = new CdrPatient()
  patient.orgId = orgId
  patient.sourceCaptureId = capture.id
  patient.ehrSystem = input.ehrSystem
  patient.ehrId = input.ehrId
  patient.noahPatientGuid = input.guid
  patient.deactivatedAt = null
  return AppDataSource.getRepository(CdrPatient).save(patient)
}

async function makeLocator(
  orgId: number,
  patientId: number,
  actionId: string,
): Promise<NoahEsActionLocator> {
  const row = new NoahEsActionLocator()
  row.orgId = orgId
  row.patientId = patientId
  row.actionId = actionId
  row.sessionId = 'session-1'
  row.dataType = 1
  return AppDataSource.getRepository(NoahEsActionLocator).save(row)
}

async function makeMeasure(
  orgId: number,
  patientId: number,
  input: { ehrId: string; source: string; sessionId: string | null },
): Promise<CdrPatientMeasure> {
  const row = new CdrPatientMeasure()
  row.orgId = orgId
  row.patientId = patientId
  row.noahSource = input.source
  row.ehrSystem = NOAH
  row.ehrId = input.ehrId
  row.ehrSessionId = input.sessionId
  row.classCode = 'AUDG'
  row.typeCode = 'PURE'
  row.data = { ear: 'R' }
  row.deactivatedAt = null
  return AppDataSource.getRepository(CdrPatientMeasure).save(row)
}

function ids(orgId: number, connectionId: number, eventId: string) {
  return { orgId, connectionId, eventId }
}

describeDb('NOAH ES certification follow-up', () => {
  it('deletes a Noah-only patient, hides search, and keeps rows', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'
    const patient = await makePatient(org.id, { guid, ehrSystem: NOAH, ehrId: guid })
    const action = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1'
    await makeLocator(org.id, patient.id, action)
    await makeMeasure(org.id, patient.id, {
      ehrId: action,
      source: 'noah_es_api',
      sessionId: 'session-1',
    })
    const kbCapture = await makeCapture(org.id, 'patient_action', action)
    const kb = await makeMeasure(org.id, patient.id, {
      ehrId: `${action}-kb`,
      source: 'noah_kb_export',
      sessionId: 'session-1',
    })
    kb.sourceCaptureId = kbCapture.id
    await AppDataSource.getRepository(CdrPatientMeasure).save(kb)
    const sunoCapture = await makeCapture(org.id, 'patient_action', `${action}-suno-cap`)
    await AppDataSource.query(`UPDATE cdr_source_capture SET ehr_record_id = ? WHERE id = ?`, [
      action,
      sunoCapture.id,
    ])
    const suno = await makeMeasure(org.id, patient.id, {
      ehrId: `${action}-suno`,
      source: 'suno_api',
      sessionId: 'session-1',
    })
    suno.sourceCaptureId = sunoCapture.id
    await AppDataSource.getRepository(CdrPatientMeasure).save(suno)
    const loose = await makeMeasure(org.id, patient.id, {
      ehrId: 'unlinked-suno',
      source: 'suno_api',
      sessionId: 's4',
    })
    const result = await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-del'),
      guid,
      transmissionAt: WHEN,
    })
    expect(result.outcome).toBe('patient_deleted')
    const stored = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: patient.id })
    expect(stored.noahDeletedAt).not.toBeNull()
    const locator = await AppDataSource.getRepository(NoahEsActionLocator).findOneByOrFail({
      orgId: org.id,
      actionId: action,
    })
    expect(locator.removedAt).not.toBeNull()
    const measures = await AppDataSource.getRepository(CdrPatientMeasure).find({
      where: { orgId: org.id, patientId: patient.id },
    })
    const linked = measures.filter((row) => row.ehrId === action)
    expect(linked.every((row) => row.deactivatedAt != null)).toBe(true)
    const unlinked = measures.find((row) => row.id === loose.id)
    expect(unlinked?.deactivatedAt).toBeNull()
    expect(measures.find((row) => row.id === kb.id)?.deactivatedAt).not.toBeNull()
    expect(
      measures.find((row) => row.noahSource === 'suno_api' && row.ehrId === `${action}-suno`)
        ?.deactivatedAt,
    ).not.toBeNull()
    const seen: number[] = []
    await forEachCandidatePage(AppDataSource, org.id, null, async (graphs) => {
      seen.push(...graphs.map((graph) => graph.patient.id))
    })
    expect(seen).not.toContain(patient.id)
    await expect(
      resolveSubjectPatientId(AppDataSource, org.id, { subjectPatientSlug: patient.slug }),
    ).rejects.toThrow()
    const visible = await AppDataSource.getRepository(CdrPatient)
      .createQueryBuilder('patient')
      .where('patient.orgId = :orgId', { orgId: org.id })
      .andWhere(activePatientSql('patient'))
      .getMany()
    expect(visible.map((row) => row.id)).not.toContain(patient.id)
    const listed = await listNoahDeletedRows(AppDataSource, { orgId: org.id, offset: 0, limit: 50 })
    expect(
      listed.rows.some((row) => row.kind === 'deleted_patient' && row.patientSlug === patient.slug),
    ).toBe(true)
    expect(
      listed.rows.every(
        (row) => row.occurredAtSource === 'noah' || row.occurredAtSource === 'received',
      ),
    ).toBe(true)
    expect(listed.rows.every((row) => row.occurredAt.length > 0)).toBe(true)
  })

  it('keeps a Suno-matched patient in search, marketing, and workflow after a Noah delete', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'
    const patient = await makePatient(org.id, { guid, ehrSystem: 1, ehrId: 'suno-2' })
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-suno'),
      guid,
      transmissionAt: null,
    })
    const stored = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: patient.id })
    expect(stored.noahDeletedAt).not.toBeNull()
    expect(stored.noahMergedIntoPatientId).toBeNull()
    const visible = await AppDataSource.getRepository(CdrPatient)
      .createQueryBuilder('patient')
      .where('patient.orgId = :orgId', { orgId: org.id })
      .andWhere(activePatientSql('patient'))
      .getMany()
    expect(visible.map((row) => row.id)).toContain(patient.id)
    const seen: number[] = []
    await forEachCandidatePage(AppDataSource, org.id, null, async (graphs) => {
      seen.push(...graphs.map((graph) => graph.patient.id))
    })
    expect(seen).toContain(patient.id)
    await expect(
      resolveSubjectPatientId(AppDataSource, org.id, { subjectPatientSlug: patient.slug }),
    ).resolves.toBe(patient.id)
    const listed = await listNoahDeletedRows(AppDataSource, { orgId: org.id, offset: 0, limit: 50 })
    const row = listed.rows.find((item) => item.kind === 'deleted_patient')
    expect(row?.occurredAtSource).toBe('received')
    expect(row?.noahOnly).toBe(false)
  })

  it('does not insert a live patient when the guid was already deleted', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3'
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const pending = await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-early'),
      guid,
      transmissionAt: WHEN,
    })
    expect(pending.outcome).toBe('delete_pending')
    const run = new CdrIngestionRun()
    run.orgId = org.id
    run.slug = generateSlug()
    run.ehrSystem = NOAH
    run.importMechanism = 2
    run.sourceRef = 'noah-es-backfill'
    run.startedAt = new Date()
    run.status = 'running'
    const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
    const resolver = await AppDataSource.transaction((manager) =>
      NoahKbExportPatientResolver.load(manager, org.id),
    )
    const handling = await new NoahEsHarvestService({
      dataSource: AppDataSource,
      connections: {} as never,
      api: {} as never,
    }).persistPatient({
      org,
      run: savedRun,
      resolver,
      noahEs: NOAH,
      chart: { patientId: guid, firstName: 'Ada', lastName: 'Lovelace' },
      counts: emptyNoahEsHarvestCounts(),
      patients: new Map(),
    })
    expect(handling.kind).toBe('guid_reuse')
    const rows = await AppDataSource.getRepository(CdrPatient).find({ where: { orgId: org.id } })
    expect(rows).toHaveLength(0)
    expect(error.mock.calls.some((call) => String(call[0]).includes('[noah-es] guid reuse'))).toBe(
      true,
    )
    error.mockRestore()
  })

  it('omits an action whose clock matches neither tombstone and still joins a rekeyed patient', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4'
    const patient = await makePatient(org.id, { guid, ehrSystem: NOAH, ehrId: guid })
    const hidden = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb4'
    await makeLocator(org.id, patient.id, hidden)
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-clock'),
      guid,
      transmissionAt: WHEN,
    })
    await AppDataSource.query(`UPDATE cdr_patient SET noah_patient_guid = ? WHERE id = ?`, [
      'cccccccc-cccc-cccc-cccc-ccccccccccc4',
      patient.id,
    ])
    const orphan = await makePatient(org.id, {
      guid: 'dddddddd-dddd-dddd-dddd-ddddddddddd4',
      ehrSystem: 1,
      ehrId: 'suno-orphan',
    })
    const orphanAction = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee4'
    const orphanLocator = await makeLocator(org.id, orphan.id, orphanAction)
    await AppDataSource.query(`UPDATE noah_es_action_locator SET removed_at = ? WHERE id = ?`, [
      WHEN,
      orphanLocator.id,
    ])
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const listed = await listNoahDeletedRows(AppDataSource, { orgId: org.id, offset: 0, limit: 50 })
    const action = listed.rows.find(
      (row) => row.kind === 'deleted_action' && row.patientSlug === patient.slug,
    )
    expect(action?.occurredAtSource).toBe('noah')
    expect(listed.rows.some((row) => row.patientSlug === orphan.slug)).toBe(false)
    expect(
      error.mock.calls.some((call) =>
        String(call[0]).includes(
          `[noah-es] deleted action clock missing orgId=${org.id} locatorId=${orphanLocator.id}`,
        ),
      ),
    ).toBe(true)
    expect(error.mock.calls.some((call) => String(call[0]).includes(orphanAction))).toBe(false)
    expect(listed.rows.every((row) => row.occurredAtSource != null)).toBe(true)
    error.mockRestore()
  })

  it('pages equal clocks without repeating a row and keeps orgs apart', async () => {
    const org = await makeOrg()
    const other = await makeOrg()
    const connection = await makeConnection(org.id)
    const otherConnection = await makeConnection(other.id)
    const patientGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'
    const patient = await makePatient(org.id, {
      guid: patientGuid,
      ehrSystem: NOAH,
      ehrId: patientGuid,
    })
    await makeLocator(org.id, patient.id, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb5')
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-page-del'),
      guid: patientGuid,
      transmissionAt: WHEN,
    })
    const sourceGuid = 'cccccccc-cccc-cccc-cccc-ccccccccccc5'
    const survivorGuid = 'dddddddd-dddd-dddd-dddd-ddddddddddd5'
    const source = await makePatient(org.id, {
      guid: sourceGuid,
      ehrSystem: NOAH,
      ehrId: sourceGuid,
    })
    await makePatient(org.id, { guid: survivorGuid, ehrSystem: NOAH, ehrId: survivorGuid })
    await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-page-merge'),
      sourceGuid,
      survivorGuid,
      transmissionAt: WHEN,
    })
    const actionPatient = await makePatient(org.id, {
      guid: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee5',
      ehrSystem: 1,
      ehrId: 'suno-action',
    })
    await makeLocator(org.id, actionPatient.id, 'ffffffff-ffff-ffff-ffff-fffffffffff5')
    await applyActionDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-page-act'),
      actionId: 'ffffffff-ffff-ffff-ffff-fffffffffff5',
      transmissionAt: LATER,
    })
    const otherPatient = await makePatient(other.id, {
      guid: '99999999-9999-9999-9999-999999999995',
      ehrSystem: NOAH,
      ehrId: '99999999-9999-9999-9999-999999999995',
    })
    await applyPatientDeleted(AppDataSource, {
      ...ids(other.id, otherConnection.id, 'evt-other'),
      guid: otherPatient.noahPatientGuid!,
      transmissionAt: WHEN,
    })
    const page1 = await listNoahDeletedRows(AppDataSource, { orgId: org.id, offset: 0, limit: 1 })
    const page2 = await listNoahDeletedRows(AppDataSource, { orgId: org.id, offset: 1, limit: 1 })
    expect(page1.rows).toHaveLength(1)
    expect(page2.rows).toHaveLength(1)
    expect(`${page1.rows[0]?.kind}:${page1.rows[0]?.sourceId}`).not.toBe(
      `${page2.rows[0]?.kind}:${page2.rows[0]?.sourceId}`,
    )
    const all = await listNoahDeletedRows(AppDataSource, { orgId: org.id, offset: 0, limit: 50 })
    expect(all.rows.some((row) => row.kind === 'deleted_patient')).toBe(true)
    expect(
      all.rows.some((row) => row.kind === 'merged_alias' && row.survivorPatientSlug != null),
    ).toBe(true)
    expect(all.rows.some((row) => row.kind === 'deleted_action' && row.measureSlug === '')).toBe(
      true,
    )
    expect(all.rows.some((row) => row.patientSlug === otherPatient.slug)).toBe(false)
    expect(
      all.rows.some((row) => row.patientSlug === source.slug && row.kind === 'merged_alias'),
    ).toBe(true)
    const chart = await listNoahDeletedRows(AppDataSource, {
      orgId: org.id,
      offset: 0,
      limit: 50,
      patientSlug: patient.slug,
    })
    expect(chart.rows.some((row) => row.kind === 'deleted_action')).toBe(true)
  })

  it('moves Noah data on merge, refuses a cycle, and unhides locators onto a live survivor', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa6'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb6'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const action = 'dddddddd-dddd-dddd-dddd-ddddddddddd6'
    await makeLocator(org.id, a.id, action)
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-a-del'),
      guid: aGuid,
      transmissionAt: EARLIER,
    })
    const merged = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-a-b'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: LATER,
    })
    expect(merged.outcome).toBe('patient_merged')
    const alias = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: a.id })
    expect(alias.noahMergedIntoPatientId).toBe(b.id)
    expect(alias.noahDeletedAt).toBeNull()
    const moved = await AppDataSource.getRepository(NoahEsActionLocator).findOneByOrFail({
      orgId: org.id,
      actionId: action,
    })
    expect(moved.patientId).toBe(b.id)
    expect(moved.removedAt).toBeNull()
    const chart = await resolveChartPatient(AppDataSource, org.id, a.slug)
    expect(chart?.id).toBe(b.id)
    expect(await resolveChartPatient(AppDataSource, org.id, 'missing-slug')).toBeNull()
    expect((await resolveChartPatient(AppDataSource, org.id, b.slug))?.id).toBe(b.id)
    const again = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-a-b-again'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: LATER,
    })
    expect(again.outcome).toBe('patient_merged')
    expect(again.changed).toBe(false)
  })

  it('refuses a merge that hops back onto the source', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa16'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb16'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-ab'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: WHEN,
    })
    const cycle = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-ba'),
      sourceGuid: bGuid,
      survivorGuid: aGuid,
      transmissionAt: LATER,
    })
    expect(cycle.outcome).toBe('merge_cycle')
    const bRow = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: b.id })
    expect(bRow.noahMergedIntoPatientId).toBeNull()
    expect(a.id).not.toBe(b.id)
  })

  it('keeps a deleted patient in place when the merge notice is not newer', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa26'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb26'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-late-del'),
      guid: aGuid,
      transmissionAt: LATER,
    })
    const stale = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-stale'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: EARLIER,
    })
    expect(stale.outcome).toBe('stale_merge')
    const row = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: a.id })
    expect(row.noahDeletedAt).not.toBeNull()
    expect(row.noahMergedIntoPatientId).toBeNull()
  })

  it('keeps a deleted survivor deleted when a live patient merges into it', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb7'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-b'),
      guid: bGuid,
      transmissionAt: WHEN,
    })
    const merged = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-into-b'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: LATER,
    })
    expect(merged.outcome).toBe('patient_merged')
    const source = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: a.id })
    const survivor = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: b.id })
    expect(source.noahMergedIntoPatientId).toBe(b.id)
    expect(survivor.noahDeletedAt).not.toBeNull()
  })

  it('leaves removed_at set when an action is updated after it was deleted', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa8'
    const action = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb8'
    const patient = await makePatient(org.id, { guid, ehrSystem: NOAH, ehrId: guid })
    await makeLocator(org.id, patient.id, action)
    await makeMeasure(org.id, patient.id, {
      ehrId: action,
      source: 'noah_es_api',
      sessionId: 'sess',
    })
    await applyActionDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-act'),
      actionId: action,
      transmissionAt: WHEN,
    })
    const run = new CdrIngestionRun()
    run.orgId = org.id
    run.slug = generateSlug()
    run.ehrSystem = NOAH
    run.importMechanism = 2
    run.sourceRef = 'noah-es-event-drain'
    run.startedAt = new Date()
    run.status = 'running'
    const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
    await expect(
      writeNoahEsAction({
        dataSource: AppDataSource,
        org,
        run: savedRun,
        patient,
        actionId: action,
        body: { actionId: action, dataTypeCode: 1, description: 'Audiogram' },
        counts: emptyNoahEsHarvestCounts(),
        sessionId: 'sess',
        moveKbMeasure: false,
      }),
    ).resolves.toBeTruthy()
    const measures = await AppDataSource.getRepository(CdrPatientMeasure).find({
      where: { orgId: org.id, ehrId: action },
    })
    expect(measures).toHaveLength(1)
    expect(measures[0]?.deactivatedAt).not.toBeNull()
    const locator = await AppDataSource.getRepository(NoahEsActionLocator).findOneByOrFail({
      orgId: org.id,
      actionId: action,
    })
    expect(locator.removedAt).not.toBeNull()
  })

  it('does not stamp a guid back onto a merged Suno row', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const sourceGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa9'
    const survivorGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb9'
    const source = await makePatient(org.id, { guid: sourceGuid, ehrSystem: 1, ehrId: 'suno-9' })
    await makePatient(org.id, { guid: survivorGuid, ehrSystem: NOAH, ehrId: survivorGuid })
    await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-stamp'),
      sourceGuid,
      survivorGuid,
      transmissionAt: WHEN,
    })
    const stamped = await stampNoahPatientGuid(AppDataSource, {
      orgId: org.id,
      patientId: source.id,
      guid: sourceGuid,
    })
    expect(stamped).toBe(false)
    const row = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: source.id })
    expect(row.noahPatientGuid).toBeNull()
  })

  it('requeues a failed merge once and leaves another connection alone', async () => {
    const org = await makeOrg()
    const otherOrg = await makeOrg()
    const connection = await makeConnection(org.id)
    const other = await makeConnection(otherOrg.id)
    const event = new NoahEsEvent()
    event.connectionId = connection.id
    event.notificationEventId = generateSlug()
    event.eventType = 'PatientMerged'
    event.status = 'failed'
    event.outcome = 'merge_parties_missing'
    event.attempt = 2
    event.availableAt = WHEN
    event.resourceId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa10'
    event.mergeSurvivorGuid = null
    await AppDataSource.getRepository(NoahEsEvent).save(event)
    const foreign = new NoahEsEvent()
    foreign.connectionId = other.id
    foreign.notificationEventId = generateSlug()
    foreign.eventType = 'PatientMerged'
    foreign.status = 'failed'
    foreign.outcome = 'merge_parties_missing'
    foreign.attempt = 1
    foreign.availableAt = WHEN
    foreign.resourceId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb10'
    foreign.mergeSurvivorGuid = null
    await AppDataSource.getRepository(NoahEsEvent).save(foreign)
    const survivor = 'cccccccc-cccc-cccc-cccc-cccccccccc10'
    expect(
      await requeueMergePartiesMissing(AppDataSource, {
        connectionId: connection.id,
        survivorGuid: survivor,
      }),
    ).toBe(1)
    expect(
      await requeueMergePartiesMissing(AppDataSource, {
        connectionId: connection.id,
        survivorGuid: survivor,
      }),
    ).toBe(0)
    const updated = await AppDataSource.getRepository(NoahEsEvent).findOneByOrFail({ id: event.id })
    expect(updated.status).toBe('pending')
    expect(updated.mergeSurvivorGuid).toBe(survivor)
    const untouched = await AppDataSource.getRepository(NoahEsEvent).findOneByOrFail({
      id: foreign.id,
    })
    expect(untouched.status).toBe('failed')
    expect(untouched.mergeSurvivorGuid).toBeNull()
  })

  it('covers merge outcomes that do not move a live pair', async () => {
    const org = await makeOrg()
    const other = await makeOrg()
    const connection = await makeConnection(org.id)
    const same = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-same'),
      sourceGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa11',
      survivorGuid: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAA11',
      transmissionAt: WHEN,
    })
    expect(same.outcome).toBe('merge_cycle')
    const unknown = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-unknown'),
      sourceGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa12',
      survivorGuid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb12',
      transmissionAt: null,
    })
    expect(unknown.outcome).toBe('merge_unknown')
    const survivorGuid = 'cccccccc-cccc-cccc-cccc-cccccccccc12'
    await makePatient(org.id, { guid: survivorGuid, ehrSystem: NOAH, ehrId: survivorGuid })
    const targetOnly = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-target'),
      sourceGuid: 'dddddddd-dddd-dddd-dddd-dddddddddd12',
      survivorGuid,
      transmissionAt: WHEN,
    })
    expect(targetOnly.outcome).toBe('merge_target_only')
    const suno = await makePatient(org.id, {
      guid: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee12',
      ehrSystem: 1,
      ehrId: 'suno-rekey',
    })
    const rekeyed = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-rekey'),
      sourceGuid: suno.noahPatientGuid!,
      survivorGuid: 'ffffffff-ffff-ffff-ffff-ffffffffff12',
      transmissionAt: WHEN,
    })
    expect(rekeyed.outcome).toBe('merge_rekeyed')
    const rekeyedRow = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({
      id: suno.id,
    })
    expect(rekeyedRow.noahPatientGuid).toBe('ffffffff-ffff-ffff-ffff-ffffffffff12')
    expect(rekeyedRow.ehrId).toBe('suno-rekey')
    const noah = await makePatient(org.id, {
      guid: '99999999-9999-9999-9999-999999999912',
      ehrSystem: NOAH,
      ehrId: '99999999-9999-9999-9999-999999999912',
    })
    const rekeyedNoah = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-rekey-noah'),
      sourceGuid: noah.noahPatientGuid!,
      survivorGuid: '88888888-8888-8888-8888-888888888812',
      transmissionAt: WHEN,
    })
    expect(rekeyedNoah.outcome).toBe('merge_rekeyed')
    const noahRow = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: noah.id })
    expect(noahRow.ehrId).toBe('88888888-8888-8888-8888-888888888812')
    const retired = '77777777-7777-7777-7777-777777777712'
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-retired'),
      guid: retired,
      transmissionAt: WHEN,
    })
    const live = await makePatient(org.id, {
      guid: '66666666-6666-6666-6666-666666666612',
      ehrSystem: NOAH,
      ehrId: '66666666-6666-6666-6666-666666666612',
    })
    const reuse = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-reuse'),
      sourceGuid: live.noahPatientGuid!,
      survivorGuid: retired,
      transmissionAt: LATER,
    })
    expect(reuse.outcome).toBe('guid_reuse')
    const liveRow = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: live.id })
    expect(liveRow.noahPatientGuid).toBe(live.noahPatientGuid)
    const foreign = await makePatient(other.id, {
      guid: '55555555-5555-5555-5555-555555555512',
      ehrSystem: NOAH,
      ehrId: '55555555-5555-5555-5555-555555555512',
    })
    const local = await makePatient(org.id, {
      guid: '44444444-4444-4444-4444-444444444412',
      ehrSystem: NOAH,
      ehrId: '44444444-4444-4444-4444-444444444412',
    })
    const crossed = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-cross'),
      sourceGuid: local.noahPatientGuid!,
      survivorGuid: foreign.noahPatientGuid!,
      transmissionAt: WHEN,
    })
    expect(crossed.outcome).toBe('merge_rekeyed')
    const foreignRow = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({
      id: foreign.id,
    })
    expect(foreignRow.noahPatientGuid).toBe(foreign.noahPatientGuid)
  })

  it('stamps a clear guid, refuses a deleted one, and finishes a delete that arrived first', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const patient = await makePatient(org.id, {
      guid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa13',
      ehrSystem: 1,
      ehrId: 'suno-stamp',
    })
    await AppDataSource.query(`UPDATE cdr_patient SET noah_patient_guid = NULL WHERE id = ?`, [
      patient.id,
    ])
    const stamped = await stampNoahPatientGuid(AppDataSource, {
      orgId: org.id,
      patientId: patient.id,
      guid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb13',
    })
    expect(stamped).toBe(true)
    const early = 'cccccccc-cccc-cccc-cccc-cccccccccc13'
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-early-del'),
      guid: early,
      transmissionAt: WHEN,
    })
    const arrived = await makePatient(org.id, { guid: early, ehrSystem: NOAH, ehrId: early })
    const finished = await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-finish-del'),
      guid: early,
      transmissionAt: WHEN,
    })
    expect(finished.outcome).toBe('patient_deleted')
    const stored = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: arrived.id })
    expect(stored.noahDeletedAt).not.toBeNull()
    const repeat = await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-repeat'),
      guid: early,
      transmissionAt: LATER,
    })
    expect(repeat.outcome).toBe('already_deleted')
    const refused = await stampNoahPatientGuid(AppDataSource, {
      orgId: org.id,
      patientId: patient.id,
      guid: early,
    })
    expect(refused).toBe(false)
  })

  it('clears a Suno delete on merge and keeps a duplicate session measure on the source', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const sourceGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa14'
    const survivorGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb14'
    const source = await makePatient(org.id, { guid: sourceGuid, ehrSystem: 1, ehrId: 'suno-14' })
    const survivor = await makePatient(org.id, {
      guid: survivorGuid,
      ehrSystem: NOAH,
      ehrId: survivorGuid,
    })
    const action = 'cccccccc-cccc-cccc-cccc-cccccccccc14'
    await makeLocator(org.id, source.id, action)
    await makeMeasure(org.id, source.id, {
      ehrId: action,
      source: 'noah_es_api',
      sessionId: 'shared',
    })
    await makeMeasure(org.id, survivor.id, {
      ehrId: `${action}-kept`,
      source: 'suno_api',
      sessionId: 'shared',
    })
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-suno-del'),
      guid: sourceGuid,
      transmissionAt: WHEN,
    })
    const merged = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-suno-merge'),
      sourceGuid,
      survivorGuid,
      transmissionAt: LATER,
    })
    expect(merged.outcome).toBe('patient_merged')
    expect(merged.measureKeptOnSource).toBeGreaterThan(0)
    const sourceRow = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({
      id: source.id,
    })
    expect(sourceRow.noahDeletedAt).toBeNull()
    expect(sourceRow.noahMergedIntoPatientId).toBeNull()
    expect(sourceRow.noahPatientGuid).toBeNull()
    const kept = await AppDataSource.getRepository(CdrPatientMeasure).findOneByOrFail({
      orgId: org.id,
      ehrId: action,
    })
    expect(kept.patientId).toBe(source.id)
  })

  it('removes an action before its locator exists and ignores an older notice', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const pending = await applyActionDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-act-pending'),
      actionId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa15',
      transmissionAt: WHEN,
    })
    expect(pending.outcome).toBe('action_delete_pending')
    const patient = await makePatient(org.id, {
      guid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb15',
      ehrSystem: NOAH,
      ehrId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb15',
    })
    const action = 'cccccccc-cccc-cccc-cccc-cccccccccc15'
    const placed = await AppDataSource.transaction((manager) =>
      placeLocatorForTombstonedAction(manager, {
        orgId: org.id,
        actionId: action,
        patientId: patient.id,
        sessionId: 'sess',
        dataType: 1,
      }),
    )
    expect(placed).toBe(false)
    await applyActionDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-act-del'),
      actionId: action,
      transmissionAt: WHEN,
    })
    const after = await AppDataSource.transaction((manager) =>
      placeLocatorForTombstonedAction(manager, {
        orgId: org.id,
        actionId: action,
        patientId: patient.id,
        sessionId: 'sess',
        dataType: 1,
      }),
    )
    expect(after).toBe(true)
    const locator = await AppDataSource.getRepository(NoahEsActionLocator).findOneByOrFail({
      orgId: org.id,
      actionId: action,
    })
    expect(locator.removedAt).not.toBeNull()
    const older = await applyActionDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-act-old'),
      actionId: action,
      transmissionAt: EARLIER,
    })
    expect(older.outcome).toBe('already_removed')
    const newer = await applyActionDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-act-new'),
      actionId: action,
      transmissionAt: LATER,
    })
    expect(newer.outcome).toBe('action_deleted')
  })

  it('lets the event handlers fail closed and apply a confirmed delete', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const blank = {
      id: 'evt-blank',
      resourceId: '   ',
      transmissionAt: null,
      mergeSurvivorGuid: null,
    } as NoahEsEvent
    expect(
      await handleNoahEsPatientDeleted(AppDataSource, {
        orgId: org.id,
        connectionId: connection.id,
        event: blank,
      }),
    ).toBe('delete_pending')
    expect(
      await handleNoahEsActionDeleted(AppDataSource, {
        orgId: org.id,
        connectionId: connection.id,
        event: blank,
      }),
    ).toBe('action_delete_pending')
    expect(
      await handleNoahEsPatientMerged(AppDataSource, {
        orgId: org.id,
        connectionId: connection.id,
        event: blank,
      }),
    ).toBe('merge_parties_missing')
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa17'
    const patient = await makePatient(org.id, { guid, ehrSystem: NOAH, ehrId: guid })
    const deleted = await handleNoahEsPatientDeleted(AppDataSource, {
      orgId: org.id,
      connectionId: connection.id,
      event: {
        id: 'evt-h-del',
        resourceId: guid,
        transmissionAt: WHEN,
        mergeSurvivorGuid: null,
      } as NoahEsEvent,
    })
    expect(deleted).toBe('patient_deleted')
    const stored = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: patient.id })
    expect(stored.noahDeletedAt).not.toBeNull()
    const merged = await handleNoahEsPatientMerged(AppDataSource, {
      orgId: org.id,
      connectionId: connection.id,
      event: {
        id: 'evt-h-merge',
        resourceId: ' ',
        transmissionAt: WHEN,
        mergeSurvivorGuid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb17',
      } as NoahEsEvent,
    })
    expect(merged).toBe('merge_parties_missing')
    const survivorGuid = 'cccccccc-cccc-cccc-cccc-cccccccccc17'
    await makePatient(org.id, { guid: survivorGuid, ehrSystem: NOAH, ehrId: survivorGuid })
    const applied = await handleNoahEsPatientMerged(AppDataSource, {
      orgId: org.id,
      connectionId: connection.id,
      event: {
        id: 'evt-h-apply',
        resourceId: guid,
        transmissionAt: LATER,
        mergeSurvivorGuid: survivorGuid,
      } as NoahEsEvent,
    })
    expect(applied).toBe('patient_merged')
    const actionId = 'dddddddd-dddd-dddd-dddd-dddddddddd17'
    await makeLocator(org.id, patient.id, actionId)
    const removed = await handleNoahEsActionDeleted(AppDataSource, {
      orgId: org.id,
      connectionId: connection.id,
      event: {
        id: 'evt-h-act',
        resourceId: actionId,
        transmissionAt: WHEN,
        mergeSurvivorGuid: null,
      } as NoahEsEvent,
    })
    expect(removed).toBe('action_deleted')
  })
})
