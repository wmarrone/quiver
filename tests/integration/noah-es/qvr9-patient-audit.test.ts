import { expect, it, vi } from 'vitest'
import { generateSlug, requireNoahEsEhrSystem } from '@quiver/types'
import { AppDataSource } from '@api-src/db/data-source'
import { AuditLog } from '@api-src/entities/AuditLog'
import { CdrIngestionRun } from '@api-src/entities/CdrIngestionRun'
import { CdrPatient } from '@api-src/entities/CdrPatient'
import { CdrSourceCapture } from '@api-src/entities/CdrSourceCapture'
import { NoahEsConnection } from '@api-src/entities/NoahEsConnection'
import { NoahEsEvent } from '@api-src/entities/NoahEsEvent'
import { Org } from '@api-src/entities/Org'
import { resetIngestRunRegistryForTests } from '@api-src/services/cdr/ingestRunRegistry'
import {
  runNoahEsEventPass,
  type NoahEsEventGrantPort,
} from '@api-src/services/noahEs/noahEsEventDrain'
import { describeDb } from '../setup'

const NOAH = requireNoahEsEhrSystem().code
const API = 'https://api.qa.eu.noah-es.com'
const TENANT = 'tenant-qvr9'

function assertPatientAudit(
  row: AuditLog,
  input: { action: string; patientId: number; eventId: string; guid: string },
): void {
  expect(row.action).toBe(input.action)
  expect(row.resourceType).toBe('cdr_patient')
  expect(row.resourceType).not.toBe('noah_es_connection')
  expect(Number(row.resourceId)).toBe(input.patientId)
  expect(row.actorUserId).toBeNull()
  const details = row.details
  expect(details.eventId).toBe(input.eventId)
  const text = JSON.stringify(details)
  expect(text.toLowerCase()).not.toContain('guid')
  expect(text).not.toContain(input.guid)
}

async function makeOrg(): Promise<Org> {
  const org = new Org()
  org.name = `NOAH audit ${generateSlug()}`
  org.type = 2
  org.isHipaaCe = true
  org.deactivatedAt = null
  org.ehrSystem = 1
  org.ehrPracticeId = generateSlug()
  return AppDataSource.getRepository(Org).save(org)
}

async function makePatient(orgId: number, guid: string, ehrSystem: number): Promise<CdrPatient> {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.ehrSystem = ehrSystem
  run.importMechanism = 2
  run.sourceRef = 'noah-es-event-drain'
  run.startedAt = new Date()
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = ehrSystem
  cap.ehrRecordKind = 'patient'
  cap.ehrRecordId = guid
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = { id: guid }
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)
  const patient = new CdrPatient()
  patient.orgId = orgId
  patient.sourceCaptureId = savedCap.id
  patient.ehrSystem = ehrSystem
  patient.ehrId = guid
  patient.noahPatientGuid = guid
  patient.deactivatedAt = null
  return AppDataSource.getRepository(CdrPatient).save(patient)
}

async function makeConnection(orgId: number): Promise<NoahEsConnection> {
  const connection = new NoahEsConnection()
  connection.orgId = orgId
  connection.operatorStatus = 'connected_full'
  connection.deactivatedAt = null
  connection.tenantId = TENANT
  connection.apiBaseUrl = API
  return AppDataSource.getRepository(NoahEsConnection).save(connection)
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

describeDb('NOAH ES patient audits', () => {
  it('writes a cdr_patient audit after an action capture and not a guid', async () => {
    const org = await makeOrg()
    const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa96'
    const actionId = 'cccccccc-cccc-cccc-cccc-cccccccccc96'
    const patient = await makePatient(org.id, guid, 1)
    const connection = await makeConnection(org.id)
    const event = new NoahEsEvent()
    event.connectionId = connection.id
    event.notificationEventId = 'evt-qvr9-audit-action'
    event.eventType = 'ActionCreated'
    event.status = 'pending'
    event.attempt = 0
    event.availableAt = new Date('2026-06-01T00:00:00.000Z')
    event.tenantId = TENANT
    event.resourceId = actionId
    event.href = `${API}/${TENANT}/api/Patients/${guid}/sess/action/${actionId}`
    const saved = await AppDataSource.getRepository(NoahEsEvent).save(event)
    resetIngestRunRegistryForTests()
    const result = await runNoahEsEventPass({
      dataSource: AppDataSource,
      holder: `qvr9-audit-${org.id}`,
      connectionSlug: connection.slug,
      settings: { claimBatch: 25, collapseThreshold: 200, eventCap: 2, collapseCap: 1 },
      api: {
        fetchEventResource: async () => ({
          kind: 'ok' as const,
          body: { actionId, dataTypeCode: 1, description: 'Audiogram' },
        }),
      },
      harvest: { persistPatient: vi.fn(), runCollapse: vi.fn(async () => 'succeeded' as const) },
      connections: connectedGrant(),
      now: () => new Date('2026-06-01T00:00:00.000Z'),
    })
    expect(result.outcome).not.toBe('failed')
    const rows = await AppDataSource.getRepository(AuditLog).find({
      where: { actorOrgId: org.id, action: 'noah_es.action.write' },
    })
    expect(rows).toHaveLength(1)
    assertPatientAudit(rows[0]!, {
      action: 'noah_es.action.write',
      patientId: patient.id,
      eventId: saved.id,
      guid,
    })
  })

  it('writes one cdr_patient audit for the source and the survivor of a merge', async () => {
    const org = await makeOrg()
    const sourceGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa97'
    const survivorGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb97'
    const source = await makePatient(org.id, sourceGuid, NOAH)
    const survivor = await makePatient(org.id, survivorGuid, NOAH)
    const connection = await makeConnection(org.id)
    const event = new NoahEsEvent()
    event.connectionId = connection.id
    event.notificationEventId = 'evt-qvr9-audit-merge'
    event.eventType = 'PatientMerged'
    event.status = 'pending'
    event.attempt = 0
    event.availableAt = new Date('2026-06-01T00:00:00.000Z')
    event.tenantId = TENANT
    event.resourceId = sourceGuid
    event.mergeSurvivorGuid = survivorGuid
    const saved = await AppDataSource.getRepository(NoahEsEvent).save(event)
    resetIngestRunRegistryForTests()
    await runNoahEsEventPass({
      dataSource: AppDataSource,
      holder: `qvr9-merge-${org.id}`,
      connectionSlug: connection.slug,
      settings: { claimBatch: 25, collapseThreshold: 200, eventCap: 2, collapseCap: 1 },
      api: { fetchEventResource: vi.fn() },
      harvest: { persistPatient: vi.fn(), runCollapse: vi.fn(async () => 'succeeded' as const) },
      connections: connectedGrant(),
      now: () => new Date('2026-06-01T00:00:00.000Z'),
    })
    const rows = await AppDataSource.getRepository(AuditLog).find({
      where: { actorOrgId: org.id, action: 'noah_es.lifecycle.apply', resourceType: 'cdr_patient' },
    })
    expect(rows.map((row) => Number(row.resourceId)).sort((a, b) => a - b)).toEqual(
      [source.id, survivor.id].sort((a, b) => a - b),
    )
    for (const row of rows) {
      assertPatientAudit(row, {
        action: 'noah_es.lifecycle.apply',
        patientId: Number(row.resourceId),
        eventId: saved.id,
        guid: Number(row.resourceId) === source.id ? sourceGuid : survivorGuid,
      })
    }
    const connectionRows = await AppDataSource.getRepository(AuditLog).count({
      where: {
        actorOrgId: org.id,
        action: 'noah_es.lifecycle.apply',
        resourceType: 'noah_es_connection',
      },
    })
    expect(connectionRows).toBe(1)
  })
})
