import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4719'
const server = setupServer()

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('patient cohort recompute client', () => {
  it('posts a recompute and reads its status by slug', async () => {
    server.use(
      http.post(`${baseUrl}/api/rpt/patient-cohorts/recompute`, () =>
        HttpResponse.json({ slug: 'runslugrunslugrunslug01' }, { status: 202 }),
      ),
      http.get(`${baseUrl}/api/rpt/patient-cohorts/recomputes/runslugrunslugrunslug01`, () =>
        HttpResponse.json({
          slug: 'runslugrunslugrunslug01',
          status: 'succeeded',
          outcome: 'completed',
          monthsVisited: 1,
          rowsDeleted: 0,
          rowsInserted: 2,
        }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const accepted = await client.rpt.recomputePatientCohorts({}, 'practice')
    expect(accepted.slug).toBe('runslugrunslugrunslug01')
    const status = await client.rpt.getPatientCohortRecompute(accepted.slug, 'practice')
    expect(status.status).toBe('succeeded')
    expect(status.rowsInserted).toBe(2)
  })
})
