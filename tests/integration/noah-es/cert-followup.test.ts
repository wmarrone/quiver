import { createHmac } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { defaultFeatureEnabled, generateSlug, requireNoahEsEhrSystem } from '@quiver/types'
import { AppDataSource } from '@api-src/db/data-source'
import { CdrIngestionRun } from '@api-src/entities/CdrIngestionRun'
import { CdrPatient } from '@api-src/entities/CdrPatient'
import { CdrPatientMeasure } from '@api-src/entities/CdrPatientMeasure'
import { CdrSourceCapture } from '@api-src/entities/CdrSourceCapture'
import { NoahEsActionLocator } from '@api-src/entities/NoahEsActionLocator'
import { NoahEsConnection } from '@api-src/entities/NoahEsConnection'
import { NoahEsEvent } from '@api-src/entities/NoahEsEvent'
import { NoahEsWebhookService } from '@api-src/services/noahEs/NoahEsWebhookService'
import patientMergedFixture from '@api-src/services/noahEs/__tests__/fixtures/patient-merged.json'
import { Org } from '@api-src/entities/Org'
import {
  activePatientSql,
  noahRetiredPatientSql,
  resolveChartPatient,
} from '@api-src/services/cdr/activePatient'
import { activeMeasureSql } from '@api-src/services/cdr/activeMeasure'
import { listNoahDeletedRows, resetUnclockedActionLog } from '@api-src/services/cdr/noahDeletedRead'
import { loadBullseyeMeasureContext } from '@api-src/services/bullseye/bullseyeComputeLoad'
import { loadAsiMeasureContext } from '@api-src/services/arrowSpeechIndex/asiComputeLoad'
import { applyDualWrittenFact } from '@api-src/services/cdr/ingestGraph/applyDualWrittenFact'
import { applyFeedRow } from '@api-src/services/cdr/sunoFeed/applyFeedRow'
import { AuditLog } from '@api-src/entities/AuditLog'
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
  stampNoahPatientGuid,
} from '@api-src/services/noahEs/noahEsLifecycleWriter'
import { writeNoahEsAction } from '@api-src/services/noahEs/noahEsActionWrite'
import { resolveNoahEsActionPatient } from '@api-src/services/noahEs/noahEsEventPatientLookup'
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
  input: { ehrId: string; source: string; sessionId: string | null; typeCode?: string },
): Promise<CdrPatientMeasure> {
  const row = new CdrPatientMeasure()
  row.orgId = orgId
  row.patientId = patientId
  row.noahSource = input.source
  row.ehrSystem = NOAH
  row.ehrId = input.ehrId
  row.ehrSessionId = input.sessionId
  row.classCode = 'AUDG'
  row.typeCode = input.typeCode ?? 'PURE'
  row.data = { ear: 'R' }
  row.deactivatedAt = null
  return AppDataSource.getRepository(CdrPatientMeasure).save(row)
}

async function attachNoahSideMeasures(
  orgId: number,
  patientId: number,
  actionId: string,
): Promise<{ linked: CdrPatientMeasure[]; loose: CdrPatientMeasure }> {
  await makeLocator(orgId, patientId, actionId)
  const es = await makeMeasure(orgId, patientId, {
    ehrId: actionId,
    source: 'noah_es_api',
    sessionId: 'session-1',
    typeCode: 'AUDG',
  })
  const kbCapture = await makeCapture(orgId, 'patient_action', actionId)
  const kb = await makeMeasure(orgId, patientId, {
    ehrId: `${actionId}-kb`,
    source: 'noah_kb_export',
    sessionId: 'session-1',
    typeCode: 'REMS',
  })
  kb.sourceCaptureId = kbCapture.id
  await AppDataSource.getRepository(CdrPatientMeasure).save(kb)
  const sunoCapture = await makeCapture(orgId, 'patient_action', `${actionId}-suno`)
  await AppDataSource.query(`UPDATE cdr_source_capture SET ehr_record_id = ? WHERE id = ?`, [
    actionId,
    sunoCapture.id,
  ])
  const suno = await makeMeasure(orgId, patientId, {
    ehrId: `${actionId}-suno`,
    source: 'suno_api',
    sessionId: 'session-1',
    typeCode: 'REMS',
  })
  suno.sourceCaptureId = sunoCapture.id
  await AppDataSource.getRepository(CdrPatientMeasure).save(suno)
  const loose = await makeMeasure(orgId, patientId, {
    ehrId: `${actionId}-loose`,
    source: 'suno_api',
    sessionId: 'loose-session',
  })
  return { linked: [es, kb, suno], loose }
}

async function expectNoahSideOnSurvivor(
  orgId: number,
  sourceId: number,
  survivorId: number,
  linked: CdrPatientMeasure[],
  loose: CdrPatientMeasure,
): Promise<void> {
  const measures = await AppDataSource.getRepository(CdrPatientMeasure).find({ where: { orgId } })
  for (const row of linked) {
    const stored = measures.find((item) => item.id === row.id)
    expect(stored?.patientId).toBe(survivorId)
    expect(stored?.deactivatedAt).toBeNull()
  }
  const looseStored = measures.find((item) => item.id === loose.id)
  expect(looseStored?.patientId).toBe(sourceId)
  expect(looseStored?.deactivatedAt).toBeNull()
}

async function expectHiddenNoahSide(
  orgId: number,
  patient: CdrPatient,
  linked: CdrPatientMeasure[],
  loose: CdrPatientMeasure,
): Promise<void> {
  const measures = await AppDataSource.getRepository(CdrPatientMeasure).find({
    where: { orgId, patientId: patient.id },
  })
  for (const row of linked) {
    expect(measures.find((item) => item.id === row.id)?.deactivatedAt).not.toBeNull()
  }
  expect(measures.find((item) => item.id === loose.id)?.deactivatedAt).toBeNull()
  const visible = await AppDataSource.getRepository(CdrPatientMeasure)
    .createQueryBuilder('measure')
    .where('measure.orgId = :orgId', { orgId })
    .andWhere('measure.patientId = :patientId', { patientId: patient.id })
    .andWhere(activeMeasureSql('measure'))
    .getMany()
  expect(visible.map((row) => row.id)).toEqual([loose.id])
  const searched = await AppDataSource.getRepository(CdrPatient)
    .createQueryBuilder('patient')
    .where('patient.orgId = :orgId', { orgId })
    .andWhere('patient.id = :id', { id: patient.id })
    .andWhere(activePatientSql('patient'))
    .getOne()
  expect(searched?.id).toBe(patient.id)
  const bullseye = await loadBullseyeMeasureContext(AppDataSource, {
    orgId,
    patientSlug: patient.slug,
    audgMeasureSlug: linked[0]!.slug,
    remsMeasureSlug: linked[1]!.slug,
  })
  const asi = await loadAsiMeasureContext(AppDataSource, {
    orgId,
    patientSlug: patient.slug,
    audgMeasureSlug: linked[0]!.slug,
    remsMeasureSlug: linked[2]!.slug,
  })
  expect(bullseye).toMatchObject({ ok: false, status: 404 })
  expect(asi).toMatchObject({ ok: false, status: 404 })
  const bullseyeLoose = await loadBullseyeMeasureContext(AppDataSource, {
    orgId,
    patientSlug: patient.slug,
    audgMeasureSlug: loose.slug,
    remsMeasureSlug: loose.slug,
  })
  const asiLoose = await loadAsiMeasureContext(AppDataSource, {
    orgId,
    patientSlug: patient.slug,
    audgMeasureSlug: loose.slug,
    remsMeasureSlug: loose.slug,
  })
  expect(bullseyeLoose).toMatchObject({
    ok: false,
    status: 400,
    title: 'Selected measure is not an audiogram',
  })
  expect(asiLoose).toMatchObject({
    ok: false,
    status: 400,
    title: 'Selected measure is not an audiogram',
  })
}

async function makeRun(orgId: number): Promise<CdrIngestionRun> {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.ehrSystem = NOAH
  run.importMechanism = 2
  run.sourceRef = 'noah-es-event-drain'
  run.startedAt = new Date()
  run.status = 'running'
  return AppDataSource.getRepository(CdrIngestionRun).save(run)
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

  it('omits an action whose clock matches neither tombstone', async () => {
    resetUnclockedActionLog()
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
    expect(again.outcome).toBe('stale_merge')
    expect(again.changed).toBe(false)
  })

  it('moves linked Noah-side measures onto a live survivor after a delete', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa50'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb50'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const action = 'cccccccc-cccc-cccc-cccc-cccccccccc50'
    const { linked, loose } = await attachNoahSideMeasures(org.id, a.id, action)
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-side-del'),
      guid: aGuid,
      transmissionAt: EARLIER,
    })
    const merged = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-side-merge'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: LATER,
    })
    expect(merged.outcome).toBe('patient_merged')
    await expectNoahSideOnSurvivor(org.id, a.id, b.id, linked, loose)
  })

  it('moves linked Noah-side measures on a live merge', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa51'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb51'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const action = 'cccccccc-cccc-cccc-cccc-cccccccccc51'
    const { linked, loose } = await attachNoahSideMeasures(org.id, a.id, action)
    const merged = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-side-live'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: WHEN,
    })
    expect(merged.outcome).toBe('patient_merged')
    await expectNoahSideOnSurvivor(org.id, a.id, b.id, linked, loose)
  })

  it('lists a patient whose delete arrived before the row', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa52'
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-before-row'),
      guid,
      transmissionAt: WHEN,
    })
    const patient = await makePatient(org.id, { guid, ehrSystem: NOAH, ehrId: guid })
    const action = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb52'
    await makeLocator(org.id, patient.id, action)
    const finished = await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-after-row'),
      guid,
      transmissionAt: WHEN,
    })
    expect(finished.outcome).toBe('patient_deleted')
    const tombs = (await AppDataSource.query(
      `SELECT patient_id AS patientId FROM noah_es_guid_tombstone WHERE org_id = ? AND noah_guid = ?`,
      [org.id, guid],
    )) as Array<{ patientId: number | string }>
    expect(Number(tombs[0]?.patientId)).toBe(patient.id)
    const listed = await listNoahDeletedRows(AppDataSource, {
      orgId: org.id,
      offset: 0,
      limit: 50,
    })
    const patientRow = listed.rows.find(
      (row) => row.kind === 'deleted_patient' && row.patientSlug === patient.slug,
    )
    const actionRow = listed.rows.find(
      (row) => row.kind === 'deleted_action' && row.patientSlug === patient.slug,
    )
    expect(patientRow?.occurredAtSource).toBe('noah')
    expect(actionRow?.occurredAtSource).toBe('noah')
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
    ).resolves.toBe('capture_only')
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

  it('deactivates linked Noah-side measures on a Suno-matched patient delete', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa31'
    const patient = await makePatient(org.id, { guid, ehrSystem: 1, ehrId: 'suno-31' })
    const action = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb31'
    const { linked, loose } = await attachNoahSideMeasures(org.id, patient.id, action)
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-suno-del'),
      guid,
      transmissionAt: WHEN,
    })
    await expectHiddenNoahSide(org.id, patient, linked, loose)
  })

  it('deactivates linked Noah-side measures on a Suno-matched action delete', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa32'
    const patient = await makePatient(org.id, { guid, ehrSystem: 1, ehrId: 'suno-32' })
    const action = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb32'
    const { linked, loose } = await attachNoahSideMeasures(org.id, patient.id, action)
    await applyActionDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-suno-act'),
      actionId: action,
      transmissionAt: WHEN,
    })
    await expectHiddenNoahSide(org.id, patient, linked, loose)
    const chart = await listNoahDeletedRows(AppDataSource, {
      orgId: org.id,
      offset: 0,
      limit: 200,
      patientSlug: patient.slug,
    })
    const slugs = chart.rows
      .filter((row) => row.kind === 'deleted_action')
      .map((row) => row.measureSlug)
    expect(slugs).toEqual(expect.arrayContaining(linked.map((row) => row.slug)))
    expect(slugs).not.toContain(loose.slug)
    expect(slugs).toHaveLength(linked.length)
  })

  it('returns both deleted actions on the chart', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa33'
    const patient = await makePatient(org.id, { guid, ehrSystem: NOAH, ehrId: guid })
    const first = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb33'
    const second = 'cccccccc-cccc-cccc-cccc-cccccccccc33'
    await makeLocator(org.id, patient.id, first)
    await makeLocator(org.id, patient.id, second)
    await applyActionDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-a1'),
      actionId: first,
      transmissionAt: WHEN,
    })
    await applyActionDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-a2'),
      actionId: second,
      transmissionAt: LATER,
    })
    const chart = await listNoahDeletedRows(AppDataSource, {
      orgId: org.id,
      offset: 0,
      limit: 200,
      patientSlug: patient.slug,
    })
    expect(chart.rows.filter((row) => row.kind === 'deleted_action')).toHaveLength(2)
  })

  it('finishes opposite merges without a deadlock', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa34'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb34'
    await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const settled = await Promise.allSettled([
      applyPatientMerged(AppDataSource, {
        ...ids(org.id, connection.id, 'evt-ab'),
        sourceGuid: aGuid,
        survivorGuid: bGuid,
        transmissionAt: WHEN,
      }),
      applyPatientMerged(AppDataSource, {
        ...ids(org.id, connection.id, 'evt-ba'),
        sourceGuid: bGuid,
        survivorGuid: aGuid,
        transmissionAt: WHEN,
      }),
    ])
    expect(settled.map((item) => item.status)).toEqual(['fulfilled', 'fulfilled'])
    const outcomes = settled.map((item) =>
      item.status === 'fulfilled' ? item.value.outcome : item.reason,
    )
    expect(outcomes.sort()).toEqual(['merge_cycle', 'patient_merged'])
  })

  it('records one effect and one audit row for concurrent identical deletes and merges', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa35'
    const patient = await makePatient(org.id, { guid, ehrSystem: NOAH, ehrId: guid })
    const deleted = await Promise.all([
      applyPatientDeleted(AppDataSource, {
        ...ids(org.id, connection.id, 'evt-d1'),
        guid,
        transmissionAt: WHEN,
      }),
      applyPatientDeleted(AppDataSource, {
        ...ids(org.id, connection.id, 'evt-d2'),
        guid,
        transmissionAt: WHEN,
      }),
    ])
    expect(deleted.map((row) => row.outcome).sort()).toEqual(['already_deleted', 'patient_deleted'])
    const deleteAudits = await AppDataSource.getRepository(AuditLog).count({
      where: {
        action: 'noah_es.lifecycle.apply',
        resourceType: 'noah_es_connection',
        resourceId: connection.id,
        effectiveOrgId: org.id,
      },
    })
    expect(deleteAudits).toBe(1)
    const deletePatientAudits = await AppDataSource.getRepository(AuditLog).find({
      where: {
        action: 'noah_es.lifecycle.apply',
        resourceType: 'cdr_patient',
        effectiveOrgId: org.id,
      },
    })
    expect(deletePatientAudits.map((row) => row.resourceId)).toEqual([patient.id])

    const mergeOrg = await makeOrg()
    const mergeConnection = await makeConnection(mergeOrg.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa36'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb36'
    const source = await makePatient(mergeOrg.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const survivor = await makePatient(mergeOrg.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const merged = await Promise.all([
      applyPatientMerged(AppDataSource, {
        ...ids(mergeOrg.id, mergeConnection.id, 'evt-m1'),
        sourceGuid: aGuid,
        survivorGuid: bGuid,
        transmissionAt: WHEN,
      }),
      applyPatientMerged(AppDataSource, {
        ...ids(mergeOrg.id, mergeConnection.id, 'evt-m2'),
        sourceGuid: aGuid,
        survivorGuid: bGuid,
        transmissionAt: WHEN,
      }),
    ])
    expect(merged.map((row) => row.outcome).sort()).toEqual(['patient_merged', 'stale_merge'])
    expect(merged.filter((row) => row.changed)).toHaveLength(1)
    const mergeAudits = await AppDataSource.getRepository(AuditLog).count({
      where: {
        action: 'noah_es.lifecycle.apply',
        resourceType: 'noah_es_connection',
        resourceId: mergeConnection.id,
        effectiveOrgId: mergeOrg.id,
      },
    })
    expect(mergeAudits).toBe(1)
    const mergePatientAudits = await AppDataSource.getRepository(AuditLog).find({
      where: {
        action: 'noah_es.lifecycle.apply',
        resourceType: 'cdr_patient',
        effectiveOrgId: mergeOrg.id,
      },
    })
    expect(
      mergePatientAudits.map((row) => row.resourceId).sort((a, b) => Number(a) - Number(b)),
    ).toEqual([source.id, survivor.id].sort((a, b) => a - b))
  })

  it('leaves an action updated during a merge on the survivor', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa37'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb37'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const action = 'cccccccc-cccc-cccc-cccc-cccccccccc37'
    await makeLocator(org.id, a.id, action)
    const run = await makeRun(org.id)
    const [merged, written] = await Promise.all([
      applyPatientMerged(AppDataSource, {
        ...ids(org.id, connection.id, 'evt-race'),
        sourceGuid: aGuid,
        survivorGuid: bGuid,
        transmissionAt: WHEN,
      }),
      writeNoahEsAction({
        dataSource: AppDataSource,
        org,
        run,
        patient: a,
        actionId: action,
        body: { actionId: action, dataTypeCode: 1, description: 'Audiogram' },
        counts: emptyNoahEsHarvestCounts(),
        sessionId: 'sess',
        moveKbMeasure: false,
      }),
    ])
    expect(merged.outcome).toBe('patient_merged')
    expect(written).toBe('capture_only')
    const locator = await AppDataSource.getRepository(NoahEsActionLocator).findOneByOrFail({
      orgId: org.id,
      actionId: action,
    })
    expect(locator.patientId).toBe(b.id)
    expect(locator.removedAt).toBeNull()
  })

  it('turns a rekey into a merge when the survivor row commits first', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const sourceGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa38'
    const survivorGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb38'
    const source = await makePatient(org.id, {
      guid: sourceGuid,
      ehrSystem: NOAH,
      ehrId: sourceGuid,
    })
    const original = AppDataSource.createQueryRunner.bind(AppDataSource)
    let inserted = false
    AppDataSource.createQueryRunner = () => {
      const qr = original()
      const query = qr.query.bind(qr)
      qr.query = (async (sql: string, params?: unknown[], useStructuredResult?: boolean) => {
        const result = await query(sql, params, useStructuredResult)
        if (!inserted && sql.includes('FROM cdr_patient') && sql.includes('FOR UPDATE')) {
          inserted = true
          const capture = await makeCapture(org.id, 'patient', survivorGuid)
          await query(
            `INSERT INTO cdr_patient
               (org_id, slug, source_capture_id, ehr_system, ehr_id, noah_patient_guid, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
            [org.id, generateSlug(), capture.id, NOAH, survivorGuid, survivorGuid],
          )
        }
        return result
      }) as typeof qr.query
      return qr
    }
    try {
      const result = await applyPatientMerged(AppDataSource, {
        ...ids(org.id, connection.id, 'evt-rekey-race'),
        sourceGuid,
        survivorGuid,
        transmissionAt: WHEN,
      })
      expect(result.outcome).toBe('patient_merged')
      const alias = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: source.id })
      expect(alias.noahMergedIntoPatientId).not.toBeNull()
      expect(alias.ehrId).toBe(sourceGuid)
    } finally {
      AppDataSource.createQueryRunner = original
    }
  })

  it('flattens A to B to C and leaves a replay unchanged', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa39'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb39'
    const cGuid = 'cccccccc-cccc-cccc-cccc-cccccccccc39'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const c = await makePatient(org.id, { guid: cGuid, ehrSystem: NOAH, ehrId: cGuid })
    await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-ab'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: WHEN,
    })
    const flattened = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-bc'),
      sourceGuid: bGuid,
      survivorGuid: cGuid,
      transmissionAt: LATER,
    })
    expect(flattened.outcome).toBe('patient_merged')
    const alias = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: a.id })
    const middle = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: b.id })
    expect(alias.noahMergedIntoPatientId).toBe(c.id)
    expect(middle.noahMergedIntoPatientId).toBe(c.id)
    const replayA = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-ab-again'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: WHEN,
    })
    const replayB = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-bc-again'),
      sourceGuid: bGuid,
      survivorGuid: cGuid,
      transmissionAt: LATER,
    })
    expect(replayA.outcome).toBe('stale_merge')
    expect(replayA.changed).toBe(false)
    expect(replayB.outcome).toBe('stale_merge')
    expect(replayB.changed).toBe(false)
  })

  it('keeps a locator on the survivor after a later action update', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa40'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb40'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const action = 'cccccccc-cccc-cccc-cccc-cccccccccc40'
    await makeLocator(org.id, a.id, action)
    await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-move'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: WHEN,
    })
    const written = await writeNoahEsAction({
      dataSource: AppDataSource,
      org,
      run: await makeRun(org.id),
      patient: a,
      actionId: action,
      body: { actionId: action, dataTypeCode: 1, description: 'Audiogram' },
      counts: emptyNoahEsHarvestCounts(),
      sessionId: 'sess',
      moveKbMeasure: false,
    })
    expect(written).toBe('capture_only')
    const locator = await AppDataSource.getRepository(NoahEsActionLocator).findOneByOrFail({
      orgId: org.id,
      actionId: action,
    })
    expect(locator.patientId).toBe(b.id)
    expect(locator.removedAt).toBeNull()
  })

  it('resolves a merged guid to the survivor for an action update', async () => {
    const cases = [
      {
        aGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa60',
        bGuid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb60',
        action: 'cccccccc-cccc-cccc-cccc-cccccccccc60',
        ehrSystem: NOAH,
        ehrId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa60',
      },
      {
        aGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa61',
        bGuid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb61',
        action: 'cccccccc-cccc-cccc-cccc-cccccccccc61',
        ehrSystem: 1,
        ehrId: 'suno-61',
      },
    ]
    for (const item of cases) {
      const org = await makeOrg()
      const connection = await makeConnection(org.id)
      const a = await makePatient(org.id, {
        guid: item.aGuid,
        ehrSystem: item.ehrSystem,
        ehrId: item.ehrId,
      })
      const b = await makePatient(org.id, { guid: item.bGuid, ehrSystem: NOAH, ehrId: item.bGuid })
      await makeLocator(org.id, a.id, item.action)
      await applyPatientMerged(AppDataSource, {
        ...ids(org.id, connection.id, `evt-resolve-${item.ehrSystem}`),
        sourceGuid: item.aGuid,
        survivorGuid: item.bGuid,
        transmissionAt: WHEN,
      })
      const resolved = await resolveNoahEsActionPatient(AppDataSource, org.id, item.aGuid)
      expect(resolved.status).toBe('patient')
      if (resolved.status !== 'patient') return
      expect(resolved.patient.id).toBe(b.id)
      await writeNoahEsAction({
        dataSource: AppDataSource,
        org,
        run: await makeRun(org.id),
        patient: resolved.patient,
        actionId: item.action,
        body: { actionId: item.action, dataTypeCode: 1, description: 'Audiogram' },
        counts: emptyNoahEsHarvestCounts(),
        sessionId: 'sess',
        moveKbMeasure: false,
      })
      const locator = await AppDataSource.getRepository(NoahEsActionLocator).findOneByOrFail({
        orgId: org.id,
        actionId: item.action,
      })
      expect(locator.patientId).toBe(b.id)
    }
  })

  it('does not revive or alarm when harvest sees a merged guid', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa62'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb62'
    await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-harvest-merged'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: WHEN,
    })
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const run = await makeRun(org.id)
    const resolver = await AppDataSource.transaction((manager) =>
      NoahKbExportPatientResolver.load(manager, org.id),
    )
    const handling = await new NoahEsHarvestService({
      dataSource: AppDataSource,
      connections: {} as never,
      api: {} as never,
    }).persistPatient({
      org,
      run,
      resolver,
      noahEs: NOAH,
      chart: { patientId: aGuid, firstName: 'Ada', lastName: 'Lovelace' },
      counts: emptyNoahEsHarvestCounts(),
      patients: new Map(),
    })
    expect(handling.kind).toBe('guid_reuse')
    const rows = await AppDataSource.getRepository(CdrPatient).find({ where: { orgId: org.id } })
    expect(rows).toHaveLength(2)
    expect(error.mock.calls.some((call) => String(call[0]).includes('[noah-es] guid reuse'))).toBe(
      false,
    )
    error.mockRestore()
  })

  it('leaves noah_deleted_at set after a Suno re-import and a clinical upsert', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa41'
    const patient = await makePatient(org.id, { guid, ehrSystem: 1, ehrId: 'suno-41' })
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-keep'),
      guid,
      transmissionAt: WHEN,
    })
    const run = await makeRun(org.id)
    await AppDataSource.transaction(async (manager) => {
      await applyFeedRow({
        manager,
        entity: CdrPatient,
        dual: 'patient',
        captureKind: 'patient_feed',
        orgId: org.id,
        ehrSystem: 1,
        runId: run.id,
        ehrId: patient.ehrId!,
        hash: { hex: 'a'.repeat(64), hashVersion: 1 },
        rawPayload: { id: patient.ehrId! },
        incoming: {
          ehrId: patient.ehrId,
          givenName: 'Ada',
          ehrUpdatedAt: LATER,
          noahDeletedAt: null,
          noahPatientGuid: 'revive-me',
        },
      })
    })
    const existing = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({
      id: patient.id,
    })
    await AppDataSource.transaction(async (manager) => {
      await applyDualWrittenFact({
        manager,
        entity: CdrPatient,
        dual: 'patient',
        orgId: org.id,
        ehrSystem: 1,
        existing,
        incoming: {
          ehrId: patient.ehrId,
          familyName: 'Lovelace',
          ehrUpdatedAt: LATER,
          noahDeletedAt: null,
        },
        captureId: existing.sourceCaptureId,
        channel: 'api',
      })
    })
    const row = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: patient.id })
    expect(row.noahDeletedAt).not.toBeNull()
    expect(row.givenName).toBe('Ada')
    expect(row.familyName).toBe('Lovelace')
    expect(row.noahPatientGuid).toBe(guid)
  })

  it('still deletes, merges, searches, marks, and redirects when the flag is off', async () => {
    expect(defaultFeatureEnabled('org_admin', 'cdr.noah-deleted.read', 2)).toBe(false)
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const deletedGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa42'
    const deleted = await makePatient(org.id, {
      guid: deletedGuid,
      ehrSystem: NOAH,
      ehrId: deletedGuid,
    })
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-flag-del'),
      guid: deletedGuid,
      transmissionAt: WHEN,
    })
    const hidden = await AppDataSource.getRepository(CdrPatient)
      .createQueryBuilder('patient')
      .where('patient.id = :id', { id: deleted.id })
      .andWhere(activePatientSql('patient'))
      .getOne()
    expect(hidden).toBeNull()
    const marked = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: deleted.id })
    expect(marked.noahDeletedAt).not.toBeNull()
    expect(marked.noahMergedIntoPatientId).toBeNull()
    const aGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb42'
    const bGuid = 'cccccccc-cccc-cccc-cccc-cccccccccc42'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const merged = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-flag-merge'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: WHEN,
    })
    expect(merged.outcome).toBe('patient_merged')
    expect((await resolveChartPatient(AppDataSource, org.id, a.slug))?.id).toBe(b.id)
  })

  it('keeps a Noah-only deleted patient out of includeDeactivated search', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const noahGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa43'
    const sunoGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb43'
    const liveGuid = 'cccccccc-cccc-cccc-cccc-cccccccccc43'
    const noah = await makePatient(org.id, { guid: noahGuid, ehrSystem: NOAH, ehrId: noahGuid })
    const suno = await makePatient(org.id, { guid: sunoGuid, ehrSystem: 1, ehrId: 'suno-43' })
    const live = await makePatient(org.id, { guid: liveGuid, ehrSystem: NOAH, ehrId: liveGuid })
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-noah'),
      guid: noahGuid,
      transmissionAt: WHEN,
    })
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-suno'),
      guid: sunoGuid,
      transmissionAt: WHEN,
    })
    const rows = await AppDataSource.getRepository(CdrPatient)
      .createQueryBuilder('patient')
      .where('patient.orgId = :orgId', { orgId: org.id })
      .andWhere(noahRetiredPatientSql('patient'))
      .getMany()
    const idsFound = rows.map((row) => row.id)
    expect(idsFound).not.toContain(noah.id)
    expect(idsFound).toContain(suno.id)
    expect(idsFound).toContain(live.id)
  })

  it('hides locators moved onto an already-deleted survivor', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa44'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb44'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const action = 'cccccccc-cccc-cccc-cccc-cccccccccc44'
    await makeLocator(org.id, a.id, action)
    const measure = await makeMeasure(org.id, a.id, {
      ehrId: action,
      source: 'noah_es_api',
      sessionId: 'session-1',
    })
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-b-del'),
      guid: bGuid,
      transmissionAt: EARLIER,
    })
    const merged = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-into-deleted'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: LATER,
    })
    expect(merged.outcome).toBe('patient_merged')
    const locator = await AppDataSource.getRepository(NoahEsActionLocator).findOneByOrFail({
      orgId: org.id,
      actionId: action,
    })
    expect(locator.patientId).toBe(b.id)
    expect(locator.removedAt).not.toBeNull()
    const stored = await AppDataSource.getRepository(CdrPatientMeasure).findOneByOrFail({
      id: measure.id,
    })
    expect(stored.deactivatedAt).not.toBeNull()
    const survivor = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: b.id })
    expect(survivor.noahDeletedAt).not.toBeNull()
  })

  it('leaves an already-merged patient in place when a later notice names another survivor', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa46'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb46'
    const cGuid = 'cccccccc-cccc-cccc-cccc-cccccccccc46'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    await makePatient(org.id, { guid: cGuid, ehrSystem: NOAH, ehrId: cGuid })
    const action = 'dddddddd-dddd-dddd-dddd-dddddddddd46'
    await makeLocator(org.id, a.id, action)
    const measure = await makeMeasure(org.id, a.id, {
      ehrId: action,
      source: 'noah_es_api',
      sessionId: 'session-1',
    })
    await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-ab'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: WHEN,
    })
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const equal = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-ac-equal'),
      sourceGuid: aGuid,
      survivorGuid: cGuid,
      transmissionAt: WHEN,
      target: 'api',
    })
    expect(equal.outcome).toBe('stale_merge')
    expect(equal.changed).toBe(false)
    expect(error.mock.calls.some((call) => String(call[0]).includes('merge disagreement'))).toBe(
      false,
    )
    const later = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-ac'),
      sourceGuid: aGuid,
      survivorGuid: cGuid,
      transmissionAt: LATER,
      target: 'api',
    })
    expect(later.outcome).toBe('already_merged')
    expect(later.changed).toBe(false)
    const line = error.mock.calls
      .map((call) => String(call[0]))
      .find((text) => text.includes('merge disagreement'))
    expect(line).toContain('[noah-es] merge disagreement')
    expect(line).toContain('eventId=evt-ac')
    expect(line).not.toContain(aGuid)
    error.mockRestore()
    const alias = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: a.id })
    expect(alias.noahMergedIntoPatientId).toBe(b.id)
    const locator = await AppDataSource.getRepository(NoahEsActionLocator).findOneByOrFail({
      orgId: org.id,
      actionId: action,
    })
    expect(locator.patientId).toBe(b.id)
    const stored = await AppDataSource.getRepository(CdrPatientMeasure).findOneByOrFail({
      id: measure.id,
    })
    expect(stored.patientId).toBe(b.id)
    const tombs = (await AppDataSource.query(
      `SELECT merged_into_guid AS mergedIntoGuid
         FROM noah_es_guid_tombstone
        WHERE org_id = ? AND noah_guid = ?`,
      [org.id, aGuid],
    )) as Array<{ mergedIntoGuid: string }>
    expect(tombs[0]?.mergedIntoGuid).toBe(bGuid)
  })

  it('locks the hop target with the other patients before it merges', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa45'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb45'
    const cGuid = 'cccccccc-cccc-cccc-cccc-cccccccccc45'
    await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const c = await makePatient(org.id, { guid: cGuid, ehrSystem: NOAH, ehrId: cGuid })
    await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-ab'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: WHEN,
    })
    const hopped = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-ca'),
      sourceGuid: cGuid,
      survivorGuid: aGuid,
      transmissionAt: LATER,
    })
    expect(hopped.outcome).toBe('patient_merged')
    const moved = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: c.id })
    expect(moved.noahMergedIntoPatientId).toBe(b.id)
  })

  it('does not rekey when the guid column no longer matches', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const sourceGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa47'
    const storedGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb47'
    const survivorGuid = 'cccccccc-cccc-cccc-cccc-cccccccccc47'
    const source = await makePatient(org.id, {
      guid: storedGuid,
      ehrSystem: NOAH,
      ehrId: sourceGuid,
    })
    const result = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-stale-rekey'),
      sourceGuid,
      survivorGuid,
      transmissionAt: WHEN,
    })
    expect(result.outcome).toBe('stale_merge')
    expect(result.changed).toBe(false)
    const row = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: source.id })
    expect(row.noahPatientGuid).toBe(storedGuid)
    expect(row.ehrId).toBe(sourceGuid)
    expect(row.noahMergedIntoPatientId).toBeNull()
  })

  it('does not rewrite an unknown merge, and still switches a delete tombstone', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const sourceGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa48'
    const survivorGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb48'
    const otherSurvivor = 'cccccccc-cccc-cccc-cccc-cccccccccc48'
    await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-unknown-first'),
      sourceGuid,
      survivorGuid,
      transmissionAt: null,
    })
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const later = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-unknown-later'),
      sourceGuid,
      survivorGuid: otherSurvivor,
      transmissionAt: WHEN,
      target: 'api',
    })
    expect(later.outcome).toBe('already_merged')
    expect(later.changed).toBe(false)
    expect(String(error.mock.calls[0]?.[0])).toContain('[noah-es] merge disagreement')
    expect(String(error.mock.calls[0]?.[0])).not.toContain(sourceGuid)
    error.mockRestore()
    const kept = (await AppDataSource.query(
      `SELECT kind, merged_into_guid AS mergedIntoGuid, transmission_at AS transmissionAt
         FROM noah_es_guid_tombstone
        WHERE org_id = ? AND noah_guid = ?`,
      [org.id, sourceGuid],
    )) as Array<{ kind: string; mergedIntoGuid: string; transmissionAt: Date | null }>
    expect(kept[0]).toMatchObject({
      kind: 'merged',
      mergedIntoGuid: survivorGuid,
      transmissionAt: null,
    })
    const deletedGuid = 'dddddddd-dddd-dddd-dddd-dddddddddd48'
    await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-absent-del'),
      guid: deletedGuid,
      transmissionAt: WHEN,
    })
    const switched = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-absent-merge'),
      sourceGuid: deletedGuid,
      survivorGuid,
      transmissionAt: LATER,
    })
    expect(switched.outcome).toBe('merge_unknown')
    expect(switched.changed).toBe(true)
    const row = (await AppDataSource.query(
      `SELECT kind, merged_into_guid AS mergedIntoGuid
         FROM noah_es_guid_tombstone
        WHERE org_id = ? AND noah_guid = ?`,
      [org.id, deletedGuid],
    )) as Array<{ kind: string; mergedIntoGuid: string }>
    expect(row[0]).toMatchObject({ kind: 'merged', mergedIntoGuid: survivorGuid })
  })

  it('hides locators when the survivor row is deleted and has no tombstone', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const aGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa49'
    const bGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb49'
    const a = await makePatient(org.id, { guid: aGuid, ehrSystem: NOAH, ehrId: aGuid })
    const b = await makePatient(org.id, { guid: bGuid, ehrSystem: NOAH, ehrId: bGuid })
    const action = 'cccccccc-cccc-cccc-cccc-cccccccccc49'
    await makeLocator(org.id, a.id, action)
    await AppDataSource.query(`UPDATE cdr_patient SET noah_deleted_at = ? WHERE id = ?`, [
      EARLIER,
      b.id,
    ])
    const merged = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-no-tomb'),
      sourceGuid: aGuid,
      survivorGuid: bGuid,
      transmissionAt: LATER,
    })
    expect(merged.outcome).toBe('patient_merged')
    const locator = await AppDataSource.getRepository(NoahEsActionLocator).findOneByOrFail({
      orgId: org.id,
      actionId: action,
    })
    expect(locator.patientId).toBe(b.id)
    expect(locator.removedAt).not.toBeNull()
  })

  it('QVR-73: receives PatientMerged fixture, persists merge_survivor_guid, applies merge, enforces N34/BH73B-3, and maps follow-on delete outcomes', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const slug = `qvr73-${generateSlug()}`
    const secret = 'qvr73-test-webhook-secret'
    await AppDataSource.query(
      `UPDATE noah_es_connection SET slug = ?, event_notification_secret_ciphertext = ? WHERE id = ?`,
      [slug, 'enc-secret', connection.id],
    )

    const webhook = new NoahEsWebhookService({
      dataSource: AppDataSource,
      cipher: { decrypt: async () => secret } as never,
      store: { consumeRate: async () => true } as never,
      webhookMaxPerConnectionHour: async () => 1000,
    })

    const sign = (body: Buffer) => createHmac('sha256', secret).update(body).digest('base64')
    const fixtureItem = patientMergedFixture[0]!
    const srcGuid = fixtureItem.Event.ResourceId
    const dstGuid = fixtureItem.Event.References.find((r) => r.Rel === 'DestinationId')!.ResourceId
    const src = await makePatient(org.id, { guid: srcGuid, ehrSystem: NOAH, ehrId: srcGuid })
    const dst = await makePatient(org.id, { guid: dstGuid, ehrSystem: NOAH, ehrId: dstGuid })

    // 1. Real receive path persists merge_survivor_guid + allowlisted DestinationId/DestinationLegacyId
    const rawBody = Buffer.from(JSON.stringify(patientMergedFixture), 'utf8')
    const receipt = await webhook.receive({
      ip: '127.0.0.1',
      connectionSlug: slug,
      contentType: 'application/json',
      rawBody,
      signatureHeader: sign(rawBody),
    })
    expect(receipt).toEqual({ status: 200, accepted: 1 })

    const stored = await AppDataSource.getRepository(NoahEsEvent).findOneByOrFail({
      connectionId: connection.id,
      notificationEventId: fixtureItem.NotificationEventId,
    })
    expect(stored.resourceId).toBe(srcGuid)
    expect(stored.mergeSurvivorGuid).toBe(dstGuid)
    expect(JSON.parse(stored.referenceIdsJson!)).toEqual([
      { rel: 'selfLegacyId', resourceId: '1000' },
      { rel: 'DestinationId', resourceId: dstGuid },
      { rel: 'DestinationLegacyId', resourceId: '1002' },
    ])

    // 2. Drain applies merge (observed QA follow-on order: PatientMerged alone -> patient_merged)
    const applied = await handleNoahEsPatientMerged(AppDataSource, {
      orgId: org.id,
      connectionId: connection.id,
      event: stored,
    })
    expect(applied).toBe('patient_merged')
    const aliasedSrc = await AppDataSource.getRepository(CdrPatient).findOneByOrFail({ id: src.id })
    expect(aliasedSrc.noahMergedIntoPatientId).toBe(dst.id)

    // 3. Follow-on PatientDeleted after merge -> §4 outcome merged_source_deleted
    const postDelete = await applyPatientDeleted(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-qvr73-post-del'),
      guid: srcGuid,
      transmissionAt: new Date('2026-10-17T00:00:00.000Z'),
    })
    expect(postDelete.outcome).toBe('merged_source_deleted')

    // 4. N34: strictly newer resend naming SAME survivor does not log disagreement
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const sameResend = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-qvr73-same'),
      sourceGuid: srcGuid,
      survivorGuid: dstGuid.toUpperCase(),
      transmissionAt: new Date('2026-10-18T00:00:00.000Z'),
      target: 'api',
    })
    expect(sameResend.outcome).toBe('already_merged')
    expect(errSpy).not.toHaveBeenCalled()

    // 5. BH73B-3: chained-hop survivor resend does not log false disagreement
    const hopGuid = '00000000-0000-4000-8000-000000000013'
    const hopPatient = await makePatient(org.id, { guid: hopGuid, ehrSystem: NOAH, ehrId: hopGuid })
    await AppDataSource.query(
      `UPDATE cdr_patient SET noah_merged_into_patient_id = ? WHERE id = ?`,
      [dst.id, hopPatient.id],
    )
    const hopResend = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-qvr73-hop'),
      sourceGuid: srcGuid,
      survivorGuid: hopGuid,
      transmissionAt: new Date('2026-10-19T00:00:00.000Z'),
      target: 'api',
    })
    expect(hopResend.outcome).toBe('already_merged')
    expect(errSpy).not.toHaveBeenCalled()

    // 6. Different-survivor strictly newer resend logs [noah-es] merge disagreement
    const otherGuid = '00000000-0000-4000-8000-000000000099'
    const diffResend = await applyPatientMerged(AppDataSource, {
      ...ids(org.id, connection.id, 'evt-qvr73-diff'),
      sourceGuid: srcGuid,
      survivorGuid: otherGuid,
      transmissionAt: new Date('2026-10-20T00:00:00.000Z'),
      target: 'api',
    })
    expect(diffResend.outcome).toBe('already_merged')
    expect(errSpy.mock.calls[0]?.[0]).toBe(
      '[noah-es] merge disagreement target=api eventId=evt-qvr73-diff',
    )
    errSpy.mockRestore()

    // 7. Malformed notice (missing DestinationId) stores null and fails closed as merge_parties_missing
    const malformedPayload = [
      {
        ...fixtureItem,
        NotificationEventId: '00000000-0000-4000-8000-000000000199',
        Event: {
          ResourceId: '00000000-0000-4000-8000-000000000088',
          References: [{ Rel: 'selfLegacyId', ResourceId: '1000' }],
        },
      },
    ]
    const malBody = Buffer.from(JSON.stringify(malformedPayload), 'utf8')
    const malReceipt = await webhook.receive({
      ip: '127.0.0.1',
      connectionSlug: slug,
      contentType: 'application/json',
      rawBody: malBody,
      signatureHeader: sign(malBody),
    })
    expect(malReceipt).toEqual({ status: 200, accepted: 1 })
    const malEvent = await AppDataSource.getRepository(NoahEsEvent).findOneByOrFail({
      connectionId: connection.id,
      notificationEventId: '00000000-0000-4000-8000-000000000199',
    })
    expect(malEvent.mergeSurvivorGuid).toBeNull()
    const malOutcome = await handleNoahEsPatientMerged(AppDataSource, {
      orgId: org.id,
      connectionId: connection.id,
      event: malEvent,
    })
    expect(malOutcome).toBe('merge_parties_missing')
  })
})
