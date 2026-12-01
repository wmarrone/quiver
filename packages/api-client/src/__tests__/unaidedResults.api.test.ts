import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { UnaidedResultsCounselingDto } from '@quiver/types'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4713'
const PATIENT = 'p'.repeat(24)
const VISIT = 'v'.repeat(24)

const server = setupServer()

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const SAMPLE_DTO: UnaidedResultsCounselingDto = {
  measuredOnVisitDate: true,
  measuredDate: '2026-11-30',
  audiogramAvailable: true,
  splWithheld: false,
  score: {
    kind: 'asi',
    value: 66,
    scaleMax: 100,
    wallLabel: 'Your Speech Access Score',
  },
  perEarImpact: [
    { ear: 'left', severityLabel: 'Mild' },
    { ear: 'right', severityLabel: 'Moderate' },
  ],
  providerMeta: {
    measureSlug: 'm'.repeat(24),
    noahSource: 'noah_es_api',
    perEarClinical: {
      left: {
        pta4DbHl: 33.75,
        severityLabel: 'Mild',
        asiPercent: 68,
        strictSiiPercent: 60,
        coverage: 1,
      },
      right: {
        pta4DbHl: 48.75,
        severityLabel: 'Moderate',
        asiPercent: 54,
        strictSiiPercent: 48,
        coverage: 1,
      },
    },
    binauralAsiPercent: 66,
    binauralStrictSiiPercent: 60,
    binauralCoverage: 1,
    asymmetryFlag: null,
    withheldSplCount: 0,
    withheldUnknownUnitCount: 0,
    withheldSplNote: null,
    intakeChiefConcern: null,
    asiIssues: [],
  },
}

describe('QVR-224: cdr.getVisitUnaidedResults api-client', () => {
  it('parses UnaidedResultsCounselingDto strictly and forwards X-Org-Context', async () => {
    server.use(
      http.get(
        `${baseUrl}/api/cdr/patients/${PATIENT}/visits/${VISIT}/unaided-results`,
        ({ request }) => {
          expect(request.headers.get('X-Org-Context')).toBe('clinic-a')
          return HttpResponse.json(SAMPLE_DTO)
        },
      ),
    )

    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    const res = await client.cdr.getVisitUnaidedResults(PATIENT, VISIT, 'clinic-a')
    expect(res).toEqual(SAMPLE_DTO)
  })

  it('rejects malformed or extra-field payloads via parseWithSchema', async () => {
    server.use(
      http.get(`${baseUrl}/api/cdr/patients/${PATIENT}/visits/${VISIT}/unaided-results`, () =>
        HttpResponse.json({ ...SAMPLE_DTO, unexpectedField: true }),
      ),
    )

    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    await expect(client.cdr.getVisitUnaidedResults(PATIENT, VISIT)).rejects.toThrow(
      /Invalid response shape/i,
    )
  })

  it('forwards AbortSignal so caller can cancel an in-flight request', async () => {
    const controller = new AbortController()
    controller.abort()

    let observedSignal: AbortSignal | undefined
    const client = new ApiClient({
      baseUrl,
      defaultTimeoutMs: 0,
      fetch: (async (_input, init) => {
        observedSignal = init?.signal ?? undefined
        throw new DOMException('Aborted', 'AbortError')
      }) as typeof globalThis.fetch,
    })

    await expect(
      client.cdr.getVisitUnaidedResults(PATIENT, VISIT, 'clinic-a', { signal: controller.signal }),
    ).rejects.toThrow()
    expect(observedSignal).toBe(controller.signal)
    expect(observedSignal?.aborted).toBe(true)
  })
})
