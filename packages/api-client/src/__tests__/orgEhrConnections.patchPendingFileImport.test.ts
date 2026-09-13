import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4721'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('orgEhrConnections.patchPendingFileImport', () => {
  it('PATCHes /ehr-connection/pending-file-import and returns the connection payload', async () => {
    server.use(
      http.patch(
        `${baseUrl}/api/orgs/acme/ehr-connection/pending-file-import`,
        async ({ request }) => {
          const body = (await request.json()) as { pendingFileImport: boolean }
          expect(body).toEqual({ pendingFileImport: true })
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
              pendingFullResyncAt: null,
              pendingFileImportAt: '2026-08-29T23:00:00.000Z',
            },
            ingestRunning: false,
            metadataHydratedAt: null,
            patientCsvImportedAt: null,
            pipeline: { files: [] },
          })
        },
      ),
    )
    const client = new ApiClient({ baseUrl })
    const res = await client.orgEhrConnections.patchPendingFileImport('acme', {
      pendingFileImport: true,
    })
    expect(res.autoSync?.pendingFileImportAt).toBe('2026-08-29T23:00:00.000Z')
  })
})
