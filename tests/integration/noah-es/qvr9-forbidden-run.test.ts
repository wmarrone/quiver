import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '@api-src/db/data-source'
import { CdrIngestionRun } from '@api-src/entities/CdrIngestionRun'
import { NoahEsConnection } from '@api-src/entities/NoahEsConnection'
import { NoahEsEvent } from '@api-src/entities/NoahEsEvent'
import { Org } from '@api-src/entities/Org'
import { resetIngestRunRegistryForTests } from '@api-src/services/cdr/ingestRunRegistry'
import { NOAH_ES_EVENT_DRAIN_SOURCE_REF } from '@api-src/services/noahEs/noahEsEventConstants'
import {
  runNoahEsEventPass,
  type NoahEsEventGrantPort,
} from '@api-src/services/noahEs/noahEsEventDrain'
import { describeDb } from '../setup'

const API = 'https://api.qa.eu.noah-es.com'
const TENANT = 'tenant-qvr9'
const WHEN = new Date('2026-06-01T00:00:00.000Z')

async function makeOrg(): Promise<Org> {
  const org = new Org()
  org.name = `NOAH breaker ${generateSlug()}`
  org.type = 2
  org.isHipaaCe = true
  org.deactivatedAt = null
  org.ehrSystem = 1
  org.ehrPracticeId = generateSlug()
  return AppDataSource.getRepository(Org).save(org)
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

describeDb('NOAH ES forbidden run status', () => {
  it('persists forbidden on the ingestion run after five consecutive 403s', async () => {
    const org = await makeOrg()
    const connection = new NoahEsConnection()
    connection.orgId = org.id
    connection.operatorStatus = 'connected_full'
    connection.deactivatedAt = null
    connection.tenantId = TENANT
    connection.apiBaseUrl = API
    const savedConnection = await AppDataSource.getRepository(NoahEsConnection).save(connection)
    for (const n of [1, 2, 3, 4, 5]) {
      const event = new NoahEsEvent()
      event.connectionId = savedConnection.id
      event.notificationEventId = `evt-forbid-${n}`
      event.eventType = 'ActionCreated'
      event.status = 'pending'
      event.attempt = 0
      event.availableAt = WHEN
      event.tenantId = TENANT
      event.resourceId = `a${n}`
      event.href = `${API}/${TENANT}/api/Patients/chart/session/action/a${n}`
      await AppDataSource.getRepository(NoahEsEvent).save(event)
    }
    resetIngestRunRegistryForTests()
    const result = await runNoahEsEventPass({
      dataSource: AppDataSource,
      holder: `qvr9-forbid-${org.id}`,
      connectionSlug: savedConnection.slug,
      settings: { claimBatch: 25, collapseThreshold: 200, eventCap: 2, collapseCap: 1 },
      api: { fetchEventResource: async () => ({ kind: 'forbidden' as const }) },
      harvest: { persistPatient: vi.fn(), runCollapse: vi.fn(async () => 'succeeded' as const) },
      connections: connectedGrant(),
      now: () => WHEN,
    })
    expect(result.outcome).toBe('forbidden_breaker')
    expect(result.counts).toEqual({ failed: 5 })

    const runs = await AppDataSource.getRepository(CdrIngestionRun).find({
      where: { orgId: org.id, sourceRef: NOAH_ES_EVENT_DRAIN_SOURCE_REF },
    })
    expect(runs).toHaveLength(1)
    expect(runs[0]?.status).toBe('forbidden')
    expect(runs[0]?.status.length).toBeLessThanOrEqual(16)
    expect(runs[0]?.errorsSummary).toEqual({ failed: 5 })

    const events = await AppDataSource.getRepository(NoahEsEvent).find({
      where: { connectionId: savedConnection.id },
      order: { id: 'ASC' },
    })
    expect(events).toHaveLength(5)
    expect(events.every((row) => row.status === 'failed' && row.outcome === 'forbidden')).toBe(true)
  })
})
