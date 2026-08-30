import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4719'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('orgEhrConnections.patchAutoSync', () => {
  it('PATCHes /ehr-connection/auto-sync and returns the connection payload', async () => {
    server.use(
      http.patch(`${baseUrl}/api/orgs/acme/ehr-connection/auto-sync`, async ({ request }) => {
        const body = (await request.json()) as { enabled: boolean }
        expect(body).toEqual({ enabled: true, intervalMinutes: 120 })
        return HttpResponse.json({
          bearerTokenConfigured: true,
          bearerTokenPreview: 'abcd…wxyz',
          bearerTokenRotatedAt: null,
          lastTest: { at: '2026-08-20T00:00:00.000Z', status: 'success' },
          lastSync: null,
          appointmentsHarvestState: null,
          patientMeasuresHarvestState: null,
          incrementalHarvestState: null,
          autoSync: {
            enabled: true,
            intervalMinutes: 120,
            effectiveIntervalMinutes: 120,
            nextDueAt: '2026-08-23T20:00:00.000Z',
            pausedAt: null,
            pauseReason: null,
            lastScheduledSuccessAt: null,
            lastScheduledFinishedAt: null,
            retestRequired: false,
            pendingFullResyncAt: null,
          },
          ingestRunning: false,
        })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const res = await client.orgEhrConnections.patchAutoSync('acme', {
      enabled: true,
      intervalMinutes: 120,
    })
    expect(res.autoSync?.enabled).toBe(true)
    expect(res.autoSync?.intervalMinutes).toBe(120)
  })
})
