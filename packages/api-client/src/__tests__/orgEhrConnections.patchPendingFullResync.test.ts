import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4720'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('orgEhrConnections.patchPendingFullResync', () => {
  it('PATCHes /ehr-connection/full-resync and returns the connection payload', async () => {
    server.use(
      http.patch(`${baseUrl}/api/orgs/acme/ehr-connection/full-resync`, async ({ request }) => {
        const body = (await request.json()) as { pendingFullResync: boolean }
        expect(body).toEqual({ pendingFullResync: true })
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
            nextDueAt: '2026-08-29T23:00:00.000Z',
            pausedAt: null,
            pauseReason: null,
            lastScheduledSuccessAt: null,
            lastScheduledFinishedAt: null,
            retestRequired: false,
            pendingFullResyncAt: '2026-08-29T23:00:00.000Z',
          },
          ingestRunning: false,
        })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const res = await client.orgEhrConnections.patchPendingFullResync('acme', {
      pendingFullResync: true,
    })
    expect(res.autoSync?.pendingFullResyncAt).toBe('2026-08-29T23:00:00.000Z')
  })
})
