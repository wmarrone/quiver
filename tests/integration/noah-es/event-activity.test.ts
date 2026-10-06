import { expect, it } from 'vitest'
import { generateSlug, ORG_TYPE_BY_KEY, requireNoahEsEhrSystem } from '@quiver/types'
import { AppDataSource } from '@api-src/db/data-source'
import { CdrIngestionRun } from '@api-src/entities/CdrIngestionRun'
import { CdrPatient } from '@api-src/entities/CdrPatient'
import { CdrSourceCapture } from '@api-src/entities/CdrSourceCapture'
import { NoahEsActionLocator } from '@api-src/entities/NoahEsActionLocator'
import { NoahEsConnection } from '@api-src/entities/NoahEsConnection'
import { NoahEsEvent } from '@api-src/entities/NoahEsEvent'
import { Org } from '@api-src/entities/Org'
import { harvestErrorsSummary } from '@api-src/services/noahEs/NoahEsHarvestService'
import { emptyNoahEsHarvestCounts } from '@api-src/services/noahEs/noahEsHarvestLoop'
import { readNoahEsEventActivity } from '@api-src/services/noahEs/noahEsEventActivity'
import { describeDb } from '../setup'

const ADA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const GRACE = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const HREF = 'https://api.example.test/secret-href'
const BACKFILL_ACTION = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
const NOTICE_ACTION = 'dddddddd-dddd-dddd-dddd-dddddddddddd'
const BACKFILL_SESSION = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'
const NOTICE_SESSION = 'ffffffff-ffff-ffff-ffff-ffffffffffff'

describeDb('NOAH ES webhook history', () => {
  it('classifies notices into CDR effects and keeps the summary on the whole window', async () => {
    const org = await makeOrg()
    const connection = await makeConnection(org.id)
    const ada = await makePatient(org.id, ADA, 'Ada Lovelace')
    ada.deactivatedAt = new Date()
    await AppDataSource.getRepository(CdrPatient).save(ada)
    await makePatient(org.id, GRACE, 'Grace Hopper')
    const now = Date.now()
    await makeEvent(connection.id, {
      eventType: 'PatientUpdated',
      status: 'succeeded',
      outcome: 'created',
      resourceId: GRACE,
      href: HREF,
      at: new Date(now),
    })
    await makeEvent(connection.id, {
      eventType: 'PatientCreated',
      status: 'succeeded',
      outcome: 'guid',
      resourceId: ADA,
      href: HREF,
      at: new Date(now - 60_000),
    })
    await makeAction(org.id, {
      connectionId: connection.id,
      actionId: NOTICE_ACTION,
      sessionId: NOTICE_SESSION,
      sourceRef: 'noah-es-event-drain',
      patientId: ada.id,
      at: new Date(now - 120_000),
    })
    await makeAction(org.id, {
      connectionId: connection.id,
      actionId: BACKFILL_ACTION,
      sessionId: BACKFILL_SESSION,
      sourceRef: 'noah-es-backfill',
      patientId: ada.id,
      at: new Date(now - 180_000),
    })
    await makeEvent(connection.id, {
      eventType: 'PatientCreated',
      status: 'collapsed',
      outcome: 'collapsed',
      resourceId: ADA,
      href: HREF,
      at: new Date(now - 240_000),
    })
    await makeEvent(connection.id, {
      eventType: 'PatientUpdated',
      status: 'failed',
      outcome: 'ambiguous',
      resourceId: ADA,
      href: HREF,
      at: new Date(now - 300_000),
    })
    await makeEvent(connection.id, {
      eventType: 'ActionUpdated',
      status: 'ignored',
      outcome: 'self_echo',
      resourceId: NOTICE_ACTION,
      href: HREF,
      at: new Date(now - 360_000),
    })
    await makeEvent(connection.id, {
      eventType: 'AppPermissionsUpdated',
      status: 'succeeded',
      outcome: 'grant_refresh',
      resourceId: null,
      href: null,
      at: new Date(now - 420_000),
    })
    await makeEvent(connection.id, {
      eventType: 'PatientCreated',
      status: 'succeeded',
      outcome: 'created',
      resourceId: ADA,
      href: HREF,
      at: new Date(now - 40 * 24 * 60 * 60 * 1000),
    })
    await makeEvent(connection.id, {
      eventType: 'PatientUpdated',
      status: 'pending',
      outcome: null,
      resourceId: GRACE,
      href: HREF,
      at: new Date(now - 40 * 24 * 60 * 60 * 1000),
    })
    const collapse = new CdrIngestionRun()
    collapse.orgId = org.id
    collapse.slug = generateSlug()
    collapse.ehrSystem = requireNoahEsEhrSystem().code
    collapse.importMechanism = 2
    collapse.sourceRef = 'noah-es-collapse'
    collapse.startedAt = new Date(now - 240_000)
    collapse.status = 'succeeded'
    const counts = emptyNoahEsHarvestCounts()
    counts.patientsSeen = 4
    counts.measuresWritten = 2
    collapse.errorsSummary = harvestErrorsSummary(counts)
    await AppDataSource.getRepository(CdrIngestionRun).save(collapse)

    const audits: Array<{ orgId: number; window: string }> = []
    const full = await readNoahEsEventActivity({
      dataSource: AppDataSource,
      orgSlug: org.slug,
      window: '7d',
      cursor: null,
      audit: async (event) => {
        audits.push(event)
      },
    })
    expect(full.summary.patientsAdded).toBe(1)
    expect(full.summary.chartsRefreshed).toBe(1)
    expect(full.summary.sessionsFirstStored).toBe(1)
    expect(full.summary.measureNotices).toBe(2)
    expect(full.summary.collapsedNotices).toBe(1)
    expect(full.summary.selfEchoNotices).toBe(1)
    expect(full.summary.grantRefreshes).toBe(1)
    expect(full.summary.waiting).toBe(1)
    expect(full.summary.failed).toEqual([
      expect.objectContaining({ outcome: 'ambiguous', count: 1 }),
    ])
    expect(full.collapses).toEqual([
      expect.objectContaining({
        harvest: expect.objectContaining({ patientsSeen: 4, measuresWritten: 2 }),
      }),
    ])
    const added = full.notices.find((notice) => notice.label === 'Patient added')
    const refreshed = full.notices.find((notice) => notice.label.includes('Chart refreshed'))
    const firstSession = full.notices.find((notice) => notice.firstSessionFromNotice)
    const backfill = full.notices.find(
      (notice) =>
        notice.effect === 'measure' &&
        notice.dataTypeLabel === 'Audiogram' &&
        !notice.firstSessionFromNotice,
    )
    expect(added?.patient?.displayName).toBe('Grace Hopper')
    expect(refreshed?.patient?.displayName).toBe('Ada Lovelace')
    expect(refreshed?.matchBy).toBe('guid')
    expect(firstSession?.dataTypeLabel).toBe('Audiogram')
    expect(backfill).toBeDefined()
    expect(full.notices.some((notice) => notice.label === 'Waiting')).toBe(false)
    expect(full.notices.some((notice) => notice.effect === 'collapsed')).toBe(true)
    const serialized = JSON.stringify(full)
    expect(serialized).toContain('Ada Lovelace')
    expect(serialized).toContain('Chart refreshed')
    expect(serialized).not.toContain(ADA)
    expect(serialized).not.toContain(HREF)
    expect(serialized).not.toContain(NOTICE_SESSION)
    expect(serialized).not.toContain(BACKFILL_SESSION)
    expect(serialized).not.toContain(NOTICE_ACTION)
    expect(serialized).not.toContain(BACKFILL_ACTION)
    expect(audits).toEqual([{ orgId: org.id, window: '7d' }])

    const page = await readNoahEsEventActivity({
      dataSource: AppDataSource,
      orgSlug: org.slug,
      window: '7d',
      cursor: null,
      pageSize: 1,
    })
    expect(page.notices).toHaveLength(1)
    expect(page.summary.patientsAdded).toBe(1)
    expect(page.summary.chartsRefreshed).toBe(1)
    expect(page.nextCursor).not.toBeNull()
    const older = await readNoahEsEventActivity({
      dataSource: AppDataSource,
      orgSlug: org.slug,
      window: '7d',
      cursor: page.nextCursor,
      pageSize: 1,
    })
    expect(older.summary.patientsAdded).toBe(1)
    expect(older.notices[0]?.label).toContain('Chart refreshed')
    expect(older.notices[0]?.patient?.displayName).toBe('Ada Lovelace')
  })
})

async function makeOrg(): Promise<Org> {
  const org = new Org()
  org.name = `NOAH ES history ${generateSlug()}`
  org.type = ORG_TYPE_BY_KEY.get('aud_practice')!.code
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

async function makePatient(orgId: number, guid: string, name: string): Promise<CdrPatient> {
  const capture = await makeCapture(orgId, 'patient', guid, 'noah-es-event-drain')
  const patient = new CdrPatient()
  patient.orgId = orgId
  patient.sourceCaptureId = capture.id
  patient.ehrSystem = requireNoahEsEhrSystem().code
  patient.ehrId = guid
  patient.noahPatientGuid = guid
  patient.displayFullName = name
  patient.deactivatedAt = null
  return AppDataSource.getRepository(CdrPatient).save(patient)
}

async function makeCapture(
  orgId: number,
  kind: string,
  recordId: string,
  sourceRef: string,
): Promise<CdrSourceCapture> {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.ehrSystem = requireNoahEsEhrSystem().code
  run.importMechanism = 2
  run.sourceRef = sourceRef
  run.startedAt = new Date()
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = requireNoahEsEhrSystem().code
  cap.ehrRecordKind = kind
  cap.ehrRecordId = recordId
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = { id: recordId }
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  return AppDataSource.getRepository(CdrSourceCapture).save(cap)
}

async function makeAction(
  orgId: number,
  input: {
    connectionId: number
    actionId: string
    sessionId: string
    sourceRef: string
    patientId: number
    at: Date
  },
): Promise<void> {
  await makeCapture(orgId, 'patient_action', input.actionId, input.sourceRef)
  const locator = new NoahEsActionLocator()
  locator.orgId = orgId
  locator.actionId = input.actionId
  locator.patientId = input.patientId
  locator.sessionId = input.sessionId
  locator.dataType = 1
  await AppDataSource.getRepository(NoahEsActionLocator).save(locator)
  await makeEvent(input.connectionId, {
    eventType: 'ActionCreated',
    status: 'succeeded',
    outcome: 'measure',
    resourceId: input.actionId,
    href: HREF,
    at: input.at,
  })
}

async function makeEvent(
  connectionId: number,
  input: {
    eventType: string
    status: NoahEsEvent['status']
    outcome: string | null
    resourceId: string | null
    href: string | null
    at: Date
  },
): Promise<void> {
  const row = new NoahEsEvent()
  row.connectionId = connectionId
  row.notificationEventId = generateSlug()
  row.eventType = input.eventType
  row.status = input.status
  row.outcome = input.outcome
  row.attempt = 0
  row.availableAt = input.at
  row.resourceId = input.resourceId
  row.href = input.href
  const saved = await AppDataSource.getRepository(NoahEsEvent).save(row)
  await AppDataSource.query(`UPDATE noah_es_event SET created_at = ? WHERE id = ?`, [
    input.at,
    saved.id,
  ])
}
