import { expect, it, vi } from 'vitest'
import { generateSlug, requireNoahEsEhrSystem } from '@quiver/types'
import { AppDataSource } from '@api-src/db/data-source'
import { CdrIngestionRun } from '@api-src/entities/CdrIngestionRun'
import { CdrPatient } from '@api-src/entities/CdrPatient'
import { CdrPatientMeasure } from '@api-src/entities/CdrPatientMeasure'
import { CdrSourceCapture } from '@api-src/entities/CdrSourceCapture'
import { NoahEsConnection } from '@api-src/entities/NoahEsConnection'
import { NoahEsEvent } from '@api-src/entities/NoahEsEvent'
import { NoahEsGuidTombstone } from '@api-src/entities/NoahEsGuidTombstone'
import { Org } from '@api-src/entities/Org'
import { resetIngestRunRegistryForTests } from '@api-src/services/cdr/ingestRunRegistry'
import {
  runNoahEsEventPass,
  type NoahEsEventGrantPort,
} from '@api-src/services/noahEs/noahEsEventDrain'
import { resolveNoahEsActionPatient } from '@api-src/services/noahEs/noahEsEventPatientLookup'
import { describeDb } from '../setup'

const NOAH = requireNoahEsEhrSystem().code
const API = 'https://api.qa.eu.noah-es.com'
const TENANT = 'tenant-qvr9'

const AUDIOGRAM = Buffer.from(
  '<?xml version="1.0" encoding="utf-8"?><HIMSAAudiometricStandard xmlns="http://www.himsa.com/Measurement/Audiogram" Version="500"><ToneThresholdAudiogram><EarSide>Right</EarSide><TonePoints><StimulusFrequency>1000</StimulusFrequency><StimulusLevel>40</StimulusLevel></TonePoints></ToneThresholdAudiogram></HIMSAAudiometricStandard>',
  'utf8',
).toString('base64')

async function makeOrg(): Promise<Org> {
  const org = new Org()
  org.name = `NOAH link ${generateSlug()}`
  org.type = 2
  org.isHipaaCe = true
  org.deactivatedAt = null
  org.ehrSystem = 1
  org.ehrPracticeId = generateSlug()
  return AppDataSource.getRepository(Org).save(org)
}

async function makePatient(
  orgId: number,
  input: {
    guid: string | null
    ehrSystem: number
    ehrId: string
    deactivatedAt?: Date | null
    noahDeletedAt?: Date | null
  },
): Promise<CdrPatient> {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.ehrSystem = input.ehrSystem
  run.importMechanism = 2
  run.sourceRef = 'noah-es-event-drain'
  run.startedAt = new Date()
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = input.ehrSystem
  cap.ehrRecordKind = 'patient'
  cap.ehrRecordId = input.ehrId
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = { id: input.ehrId }
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)
  const patient = new CdrPatient()
  patient.orgId = orgId
  patient.sourceCaptureId = savedCap.id
  patient.ehrSystem = input.ehrSystem
  patient.ehrId = input.ehrId
  patient.noahPatientGuid = input.guid
  patient.deactivatedAt = input.deactivatedAt ?? null
  patient.noahDeletedAt = input.noahDeletedAt ?? null
  return AppDataSource.getRepository(CdrPatient).save(patient)
}

async function tombstone(
  orgId: number,
  noahGuid: string,
  kind: 'deleted' | 'merged',
  mergedIntoGuid: string | null,
): Promise<void> {
  const row = new NoahEsGuidTombstone()
  row.orgId = orgId
  row.noahGuid = noahGuid
  row.kind = kind
  row.mergedIntoGuid = mergedIntoGuid
  row.patientId = null
  row.transmissionAt = new Date('2026-10-04T12:00:00.000Z')
  await AppDataSource.getRepository(NoahEsGuidTombstone).save(row)
}

function connectedGrant(): NoahEsEventGrantPort {
  return {
    readGrantForHarvest: async () => undefined,
    readSavedGrant: async () => ({
      connected: true,
      operatorStatus: 'connected_full',
      grantedDataTypeCodes: [1],
    }),
  }
}

describeDb('NOAH ES action patient link', () => {
  it('resolves a live survivor and withholds a deactivated or unlinked one', async () => {
    const org = await makeOrg()
    const source = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa91'
    const liveGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb91'
    const deadGuid = 'cccccccc-cccc-cccc-cccc-cccccccccc91'
    const offGuid = 'dddddddd-dddd-dddd-dddd-dddddddddd91'
    const retiredGuid = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee91'
    const live = await makePatient(org.id, { guid: liveGuid, ehrSystem: 1, ehrId: 'suno-live' })
    await makePatient(org.id, {
      guid: deadGuid,
      ehrSystem: 1,
      ehrId: 'suno-off',
      deactivatedAt: new Date('2026-10-02T00:00:00.000Z'),
    })
    await makePatient(org.id, { guid: offGuid, ehrSystem: 1, ehrId: 'suno-tomb' })
    await makePatient(org.id, {
      guid: retiredGuid,
      ehrSystem: NOAH,
      ehrId: retiredGuid,
      noahDeletedAt: new Date('2026-10-03T00:00:00.000Z'),
    })
    await tombstone(org.id, source, 'merged', liveGuid)
    await tombstone(org.id, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa92', 'merged', deadGuid)
    await tombstone(org.id, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa93', 'merged', offGuid)
    await tombstone(org.id, offGuid, 'deleted', null)
    await tombstone(org.id, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa94', 'merged', retiredGuid)

    const found = await resolveNoahEsActionPatient(AppDataSource, org.id, source)
    expect(found.status).toBe('patient')
    if (found.status === 'patient') expect(found.patient.id).toBe(live.id)
    expect(
      (
        await resolveNoahEsActionPatient(
          AppDataSource,
          org.id,
          'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa92',
        )
      ).status,
    ).toBe('missing')
    expect(
      (
        await resolveNoahEsActionPatient(
          AppDataSource,
          org.id,
          'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa93',
        )
      ).status,
    ).toBe('patient_retired')
    expect(
      (
        await resolveNoahEsActionPatient(
          AppDataSource,
          org.id,
          'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa94',
        )
      ).status,
    ).toBe('missing')
  })

  it('finishes a Suno patient with a deleted tombstone as patient_retired and writes no measure', async () => {
    const org = await makeOrg()
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa95'
    const actionId = 'cccccccc-cccc-cccc-cccc-cccccccccc95'
    await makePatient(org.id, { guid, ehrSystem: 1, ehrId: 'suno-95' })
    await tombstone(org.id, guid, 'deleted', null)
    const connection = new NoahEsConnection()
    connection.orgId = org.id
    connection.operatorStatus = 'connected_full'
    connection.deactivatedAt = null
    connection.tenantId = TENANT
    connection.apiBaseUrl = API
    const savedConnection = await AppDataSource.getRepository(NoahEsConnection).save(connection)
    const event = new NoahEsEvent()
    event.connectionId = savedConnection.id
    event.notificationEventId = 'evt-qvr9-action'
    event.eventType = 'ActionCreated'
    event.status = 'pending'
    event.attempt = 0
    event.availableAt = new Date('2026-06-01T00:00:00.000Z')
    event.tenantId = TENANT
    event.resourceId = actionId
    event.href = `${API}/${TENANT}/api/Patients/${guid}/sess/action/${actionId}`
    const savedEvent = await AppDataSource.getRepository(NoahEsEvent).save(event)
    resetIngestRunRegistryForTests()
    await runNoahEsEventPass({
      dataSource: AppDataSource,
      holder: `qvr9-link-${org.id}`,
      connectionSlug: savedConnection.slug,
      settings: { claimBatch: 25, collapseThreshold: 200, eventCap: 2, collapseCap: 1 },
      api: {
        fetchEventResource: vi.fn(async () => ({
          kind: 'ok' as const,
          body: {
            actionId,
            dataTypeCode: 1,
            actionDate: '2024-01-02T00:00:00Z',
            description: 'Audiogram',
            data: { legacyData: { base64EncodedData: AUDIOGRAM } },
          },
        })),
      },
      harvest: { persistPatient: vi.fn(), runCollapse: vi.fn(async () => 'succeeded' as const) },
      connections: connectedGrant(),
      now: () => new Date('2026-06-01T00:00:00.000Z'),
    })
    const stored = await AppDataSource.getRepository(NoahEsEvent).findOneByOrFail({
      id: savedEvent.id,
    })
    expect(stored.status).toBe('failed')
    expect(stored.outcome).toBe('patient_retired')
    expect(
      await AppDataSource.getRepository(CdrPatientMeasure).count({ where: { orgId: org.id } }),
    ).toBe(0)
  })
})
