import { expect, it } from 'vitest'
import { generateSlug, requireNoahEsEhrSystem } from '@quiver/types'
import type { NoahClinicalAction } from '@api-src/cdr/adapters/suno/noahClinicalAction'
import { NoahKbExportPatientResolver } from '@api-src/cdr/adapters/suno/noahKbExportPatientResolve'
import { AppDataSource } from '@api-src/db/data-source'
import { CdrIngestionRun } from '@api-src/entities/CdrIngestionRun'
import { CdrPatient } from '@api-src/entities/CdrPatient'
import { CdrPatientMeasure } from '@api-src/entities/CdrPatientMeasure'
import { CdrSourceCapture } from '@api-src/entities/CdrSourceCapture'
import { Org } from '@api-src/entities/Org'
import { LostOrgIngestLeaseError } from '@api-src/services/cdr/orgIngestLease'
import {
  emptyNoahClinicalUpsertCounters,
  NOAH_CLINICAL_SCOPE_MEASURES_ONLY,
  upsertNoahClinicalAction,
} from '@api-src/services/cdr/noahClinicalUpsert'
import { NoahEsHarvestService } from '@api-src/services/noahEs/NoahEsHarvestService'
import {
  emptyNoahEsHarvestCounts,
  runNoahEsBackfill,
} from '@api-src/services/noahEs/noahEsHarvestLoop'
import { describeDb } from '../setup'

const SSN = '999-00-0000'
const PATIENT = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const OTHER = 'dddddddd-dddd-dddd-dddd-dddddddddddd'
const ACTION = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const SESSION = 'cccccccc-cccc-cccc-cccc-cccccccccccc'

const AUDIOGRAM_XML = Buffer.from(
  `<?xml version="1.0" encoding="utf-8"?><HIMSAAudiometricStandard xmlns="http://www.himsa.com/Measurement/Audiogram" Version="500"><ToneThresholdAudiogram><EarSide>Right</EarSide><TonePoints><StimulusFrequency>1000</StimulusFrequency><StimulusLevel>40</StimulusLevel></TonePoints></ToneThresholdAudiogram></HIMSAAudiometricStandard>`,
  'utf8',
).toString('base64')

function audiogramBody(actionId: string): Record<string, unknown> {
  return {
    actionId,
    dataTypeCode: 1,
    actionDate: '2024-01-02T15:04:05',
    description: 'Audiogram',
    data: { legacyData: { base64EncodedData: AUDIOGRAM_XML } },
  }
}

function journalBody(actionId: string): Record<string, unknown> {
  return {
    actionId,
    dataTypeCode: 256,
    description: 'Journal',
    data: {
      legacyData: {
        base64EncodedData: Buffer.from('<Journal>note</Journal>', 'utf8').toString('base64'),
      },
    },
  }
}

function harvest(): NoahEsHarvestService {
  return new NoahEsHarvestService({
    dataSource: AppDataSource,
    connections: {} as never,
    api: {} as never,
  })
}

async function makeOrg(): Promise<Org> {
  const org = new Org()
  org.name = `NOAH ES harvest ${generateSlug()}`
  org.type = 2
  org.isHipaaCe = true
  org.deactivatedAt = null
  org.ehrSystem = 1
  org.ehrPracticeId = generateSlug()
  return AppDataSource.getRepository(Org).save(org)
}

async function makeRun(orgId: number): Promise<CdrIngestionRun> {
  const row = new CdrIngestionRun()
  row.orgId = orgId
  row.slug = generateSlug()
  row.ehrSystem = requireNoahEsEhrSystem().code
  row.importMechanism = 2
  row.sourceRef = 'noah-es-backfill'
  row.startedAt = new Date()
  row.status = 'running'
  return AppDataSource.getRepository(CdrIngestionRun).save(row)
}

async function makeCapture(
  orgId: number,
  runId: string,
  kind: string,
  recordId: string,
): Promise<CdrSourceCapture> {
  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.firstRunId = runId
  cap.lastRunId = runId
  cap.ehrSystem = 1
  cap.ehrRecordKind = kind
  cap.ehrRecordId = recordId
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = { id: recordId }
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  return AppDataSource.getRepository(CdrSourceCapture).save(cap)
}

describeDb('NOAH ES harvest persistence', () => {
  it('keeps Ssnumber on the capture, fills a matched Suno row, and bumps updated_at', async () => {
    const org = await makeOrg()
    const ingest = await makeRun(org.id)
    const prior = await makeCapture(org.id, ingest.id, 'patient', 'suno-1')
    const suno = new CdrPatient()
    suno.orgId = org.id
    suno.sourceCaptureId = prior.id
    suno.ehrSystem = 1
    suno.ehrId = 'suno-1'
    suno.givenName = 'Ada'
    suno.familyName = 'Lovelace'
    suno.dateOfBirth = '1973-10-04'
    suno.phone = null
    suno.deactivatedAt = null
    const saved = await AppDataSource.getRepository(CdrPatient).save(suno)
    await AppDataSource.query(
      `UPDATE cdr_patient SET updated_at = '2020-01-01 00:00:00.000' WHERE id = ?`,
      [saved.id],
    )
    const resolver = await AppDataSource.transaction((manager) =>
      NoahKbExportPatientResolver.load(manager, org.id),
    )
    const counts = emptyNoahEsHarvestCounts()
    const handling = await harvest().persistPatient({
      org,
      run: ingest,
      resolver,
      noahEs: requireNoahEsEhrSystem().code,
      chart: {
        patientId: PATIENT,
        firstName: 'Ada',
        lastName: 'Lovelace',
        birthDate: '1973-10-04T00:00:00',
        homePhone: '5550100',
        Ssnumber: SSN,
      },
      counts,
      patients: new Map(),
    })
    expect(handling.kind).toBe('actions')
    const captures = await AppDataSource.getRepository(CdrSourceCapture).find({
      where: { orgId: org.id, ehrRecordKind: 'patient', ehrRecordId: PATIENT },
    })
    expect(captures).toHaveLength(1)
    expect(captures[0]?.rawPayload).toMatchObject({ Ssnumber: SSN })
    const rows = (await AppDataSource.query(`SELECT * FROM cdr_patient WHERE org_id = ?`, [
      org.id,
    ])) as Array<Record<string, unknown>>
    expect(rows).toHaveLength(1)
    expect(Object.values(rows[0] ?? {})).not.toContain(SSN)
    expect(rows[0]?.phone).toBe('5550100')
    expect(new Date(String(rows[0]?.updated_at)).getTime()).toBeGreaterThan(
      new Date('2020-01-02').getTime(),
    )
  })

  it('increments seen_count when the same action body is harvested again', async () => {
    const org = await makeOrg()
    const ingest = await makeRun(org.id)
    const patient = await createdPatient(org, ingest, PATIENT)
    const body = audiogramBody(ACTION)
    const first = await harvest().persistAction({
      org,
      run: ingest,
      patient,
      actionId: ACTION,
      body,
      counts: emptyNoahEsHarvestCounts(),
    })
    const second = await harvest().persistAction({
      org,
      run: ingest,
      patient,
      actionId: ACTION,
      body,
      counts: emptyNoahEsHarvestCounts(),
    })
    expect(first).toBe('measure')
    expect(second).toBe('measure')
    const capture = await AppDataSource.getRepository(CdrSourceCapture).findOneByOrFail({
      orgId: org.id,
      ehrRecordKind: 'patient_action',
      ehrRecordId: ACTION,
    })
    expect(capture.seenCount).toBe(2)
  })

  it('moves a noah-kb row onto the action and leaves an existing ES row in place', async () => {
    const org = await makeOrg()
    const ingest = await makeRun(org.id)
    const patient = await createdPatient(org, ingest, PATIENT)
    const kb = await AppDataSource.getRepository(CdrPatientMeasure).save(
      AppDataSource.getRepository(CdrPatientMeasure).create({
        orgId: org.id,
        patientId: patient.id,
        ehrSystem: requireNoahEsEhrSystem().code,
        ehrId: 'noah-kb:window',
        noahSource: 'noah_kb_export',
        classCode: 'DIAG',
        typeCode: 'AUDG',
        data: { marker: 'kb-only' },
        observedAt: new Date('2024-01-02T15:04:05.000Z'),
        deactivatedAt: null,
      }),
    )
    const moved = await harvest().persistAction({
      org,
      run: ingest,
      patient,
      actionId: ACTION,
      body: audiogramBody(ACTION),
      counts: emptyNoahEsHarvestCounts(),
    })
    expect(moved).toBe('measure')
    const afterMove = await AppDataSource.getRepository(CdrPatientMeasure).find({
      where: { orgId: org.id, patientId: patient.id },
    })
    expect(afterMove).toHaveLength(1)
    expect(afterMove[0]?.ehrId).toBe(ACTION)

    const colliding = await AppDataSource.getRepository(CdrPatientMeasure).save(
      AppDataSource.getRepository(CdrPatientMeasure).create({
        orgId: org.id,
        patientId: patient.id,
        ehrSystem: requireNoahEsEhrSystem().code,
        ehrId: 'noah-kb:collision',
        noahSource: 'noah_kb_export',
        classCode: 'DIAG',
        typeCode: 'AUDG',
        data: { marker: 'second-kb' },
        observedAt: new Date('2024-01-02T15:04:05.000Z'),
        deactivatedAt: null,
      }),
    )
    const again = await harvest().persistAction({
      org,
      run: ingest,
      patient,
      actionId: ACTION,
      body: audiogramBody(ACTION),
      counts: emptyNoahEsHarvestCounts(),
    })
    expect(again).toBe('measure')
    const stillKb = await AppDataSource.getRepository(CdrPatientMeasure).findOneByOrFail({
      id: colliding.id,
    })
    expect(stillKb.ehrId).toBe('noah-kb:collision')
    const esRow = await AppDataSource.getRepository(CdrPatientMeasure).findOneByOrFail({
      id: kb.id,
    })
    expect(esRow.ehrId).toBe(ACTION)
  })

  it('does not insert a second measure when a later KB import sees the ES row', async () => {
    const org = await makeOrg()
    const ingest = await makeRun(org.id)
    const patient = await createdPatient(org, ingest, PATIENT)
    await harvest().persistAction({
      org,
      run: ingest,
      patient,
      actionId: ACTION,
      body: audiogramBody(ACTION),
      counts: emptyNoahEsHarvestCounts(),
    })
    const clinical: NoahClinicalAction = {
      source: 'noah_kb_export',
      canonicalEhrId: ACTION,
      dataType: 1,
      typeOfData: 'Audiogram',
      actionDescription: 'Pure tone audiometry',
      actionDate: new Date('2024-01-02T15:04:05.000Z'),
      sessionDate: null,
      noahPatientGuid: PATIENT,
      sunoRowId: null,
      actionId: null,
      normalized: { ToneThresholdAudiogram: {} },
      sourceUsed: 'noah_kb_export',
      captureFields: {
        id: null,
        action_id: null,
        action_date: '2024-01-02T15:04:05.000Z',
        data_type: 1,
        data_type_display: 'Audiogram',
        session_id: null,
        patient_id: PATIENT,
      },
    }
    await upsertNoahClinicalAction({
      dataSource: AppDataSource,
      org,
      run: ingest,
      patient,
      clinical,
      scope: NOAH_CLINICAL_SCOPE_MEASURES_ONLY,
      visits: [],
      devicesForMeasures: [],
      counters: emptyNoahClinicalUpsertCounters(),
      auditSource: 'noah_kb_export',
    })
    const measures = await AppDataSource.getRepository(CdrPatientMeasure).find({
      where: { orgId: org.id, patientId: patient.id },
    })
    const active = measures.filter((row) => row.deactivatedAt == null)
    expect(active).toHaveLength(1)
    expect(active[0]?.ehrSystem).toBe(requireNoahEsEhrSystem().code)
    expect(active[0]?.ehrId).toBe(ACTION)
  })

  it('stops further patient writes when the lease is lost', async () => {
    const org = await makeOrg()
    const ingest = await makeRun(org.id)
    const resolver = await AppDataSource.transaction((manager) =>
      NoahKbExportPatientResolver.load(manager, org.id),
    )
    const patients = new Map<string, CdrPatient>()
    let checks = 0
    await expect(
      runNoahEsBackfill({
        pageSize: 10,
        runSlug: ingest.slug,
        grantedDataTypes: new Set([1]),
        idempotencyKey: () => 'noah-es-harvest-lease-test-key',
        searchPatients: async () => [
          {
            patientId: PATIENT,
            firstName: 'Ada',
            lastName: 'One',
            birthDate: '1973-10-04T00:00:00',
          },
          {
            patientId: OTHER,
            firstName: 'Grace',
            lastName: 'Two',
            birthDate: '1974-01-01T00:00:00',
          },
        ],
        listSessions: async () => ({ kind: 'ok', items: [] }),
        listActions: async () => ({ kind: 'ok', items: [] }),
        getAction: async () => ({ kind: 'ok', body: {} }),
        onPatient: (chart) =>
          harvest().persistPatient({
            org,
            run: ingest,
            resolver,
            noahEs: requireNoahEsEhrSystem().code,
            chart,
            counts: emptyNoahEsHarvestCounts(),
            patients,
          }),
        onAction: async () => 'capture_only',
        throwIfAborted: () => {
          checks++
          if (checks > 2) throw new LostOrgIngestLeaseError(org.id, 'test')
        },
        heartbeat: async () => undefined,
      }),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
    const rows = await AppDataSource.getRepository(CdrPatient).find({ where: { orgId: org.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0]?.noahPatientGuid).toBe(PATIENT)
  })

  it('counts a failed capture write as failed', async () => {
    const org = await makeOrg()
    const ingest = await makeRun(org.id)
    const patient = await createdPatient(org, ingest, PATIENT)
    const ghost = new CdrIngestionRun()
    ghost.id = '999999999999'
    ghost.orgId = org.id
    ghost.slug = generateSlug()
    ghost.importMechanism = 2
    ghost.startedAt = new Date()
    ghost.status = 'running'
    const written = await harvest().persistAction({
      org,
      run: ghost,
      patient,
      actionId: ACTION,
      body: audiogramBody(ACTION),
      counts: emptyNoahEsHarvestCounts(),
    })
    expect(written).toBe('failed')
    const result = await runNoahEsBackfill({
      pageSize: 10,
      runSlug: ingest.slug,
      grantedDataTypes: new Set([1]),
      idempotencyKey: () => 'noah-es-harvest-failed-capture0',
      searchPatients: async () => [{ patientId: PATIENT }],
      listSessions: async () => ({ kind: 'ok', items: [{ sessionId: SESSION }] }),
      listActions: async () => ({ kind: 'ok', items: [{ actionId: ACTION, dataTypeCode: 1 }] }),
      getAction: async () => ({ kind: 'ok', body: audiogramBody(ACTION) }),
      onPatient: async () => ({ kind: 'actions', match: 'guid' }),
      onAction: () =>
        harvest().persistAction({
          org,
          run: ghost,
          patient,
          actionId: ACTION,
          body: audiogramBody(ACTION),
          counts: emptyNoahEsHarvestCounts(),
        }),
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(result.counts.actionsFailed).toBe(1)
    expect(result.counts.actionsCaptured).toBe(0)
    expect(result.counts.actionsCaptureOnly).toBe(0)
    expect(result.counts.patientsFailed).toBe(1)
    const stored = await AppDataSource.getRepository(CdrSourceCapture).find({
      where: { orgId: org.id, ehrRecordKind: 'patient_action', ehrRecordId: ACTION },
    })
    expect(stored).toHaveLength(0)
  })

  it('stores an unrecognized action as the full body and writes no measure', async () => {
    const org = await makeOrg()
    const ingest = await makeRun(org.id)
    const patient = await createdPatient(org, ingest, PATIENT)
    const body = journalBody(ACTION)
    const written = await harvest().persistAction({
      org,
      run: ingest,
      patient,
      actionId: ACTION,
      body,
      counts: emptyNoahEsHarvestCounts(),
    })
    expect(written).toBe('capture_only')
    const capture = await AppDataSource.getRepository(CdrSourceCapture).findOneByOrFail({
      orgId: org.id,
      ehrRecordKind: 'patient_action',
      ehrRecordId: ACTION,
    })
    expect(capture.rawPayload).toMatchObject(body)
    expect(capture.rawPayload).not.toHaveProperty('action_id')
    const measures = await AppDataSource.getRepository(CdrPatientMeasure).find({
      where: { orgId: org.id, patientId: patient.id },
    })
    expect(measures).toHaveLength(0)
  })
})

async function createdPatient(
  org: Org,
  ingest: CdrIngestionRun,
  patientId: string,
): Promise<CdrPatient> {
  const resolver = await AppDataSource.transaction((manager) =>
    NoahKbExportPatientResolver.load(manager, org.id),
  )
  const patients = new Map<string, CdrPatient>()
  const handling = await harvest().persistPatient({
    org,
    run: ingest,
    resolver,
    noahEs: requireNoahEsEhrSystem().code,
    chart: {
      patientId,
      firstName: 'Ada',
      lastName: 'Lovelace',
      birthDate: '1973-10-04T00:00:00',
    },
    counts: emptyNoahEsHarvestCounts(),
    patients,
  })
  if (handling.kind !== 'actions') throw new Error('expected a created patient')
  const patient = patients.get(patientId)
  if (patient == null) throw new Error('created patient was not registered')
  return patient
}
