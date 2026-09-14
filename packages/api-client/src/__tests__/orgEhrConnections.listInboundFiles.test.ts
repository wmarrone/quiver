import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4722'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('orgEhrConnections.listInboundFiles', () => {
  it('GETs /ehr-connection/inbound-files', async () => {
    server.use(
      http.get(`${baseUrl}/api/orgs/acme/ehr-connection/inbound-files`, () =>
        HttpResponse.json({
          files: [
            {
              slug: 'filepat001234567890123',
              kind: 'patient',
              status: 'ok',
              dropStatus: 'ok',
              dropFailureReason: null,
              importStatus: 'consumed',
              rowCount: 10,
              appliedRowCount: 10,
              deferredRowCount: 0,
              rowErrorCount: 0,
              unattachedRowCount: 0,
              importCursorRow: null,
              minSourceUpdatedAt: null,
              maxSourceUpdatedAt: null,
              importedAt: '2026-09-15T08:00:00.000Z',
              receivedAt: '2026-09-15T02:00:00.000Z',
              deliveryId: '2026_09_15_02_00_00',
              nightKey: '2026-09-15',
              wait: null,
            },
          ],
          truncated: false,
          listedCount: 1,
        }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const res = await client.orgEhrConnections.listInboundFiles('acme')
    expect(res.files).toHaveLength(1)
    expect(res.files[0]?.slug).toBe('filepat001234567890123')
    expect(res.truncated).toBe(false)
  })
})
