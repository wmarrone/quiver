import AdminSunoInboundRoute from '@/routes/admin/suno-inbound/index'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { CdrInboundDropsResponse } from '@quiver/types'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const nested: CdrInboundDropsResponse = {
  drops: [
    {
      slug: 'dropslugxxxxxxxxxxxx',
      sourceKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      sourceVersionId: 'v1',
      kind: 'patient',
      deliveryId: '09_02_2026_02_00_00',
      objectBytes: 120,
      rowCount: 2,
      rowsUnassigned: 0,
      rowsMalformed: 0,
      practiceCount: 2,
      status: 'ok',
      failureReason: null,
      receivedAt: '2026-09-02T02:10:00.000Z',
      splitFinishedAt: '2026-09-02T02:11:00.000Z',
      countMismatch: false,
      files: [
        {
          slug: 'fileslugxxxxxxxxxxxx',
          sunoPracticeId: '1333',
          kind: 'patient',
          splitS3Key: 'cdr/suno/split/practice=1333/patient/09_02_2026_02_00_00_v1.csv',
          rowCount: 1,
          minSourceUpdatedAt: null,
          maxSourceUpdatedAt: null,
          status: 'ok',
          orgSlug: 'arrow',
          orgName: 'Arrow',
        },
        {
          slug: 'fileslugyyyyyyyyyyyy',
          sunoPracticeId: '2001',
          kind: 'patient',
          splitS3Key: 'cdr/suno/split/practice=2001/patient/09_02_2026_02_00_00_v1.csv',
          rowCount: 1,
          minSourceUpdatedAt: null,
          maxSourceUpdatedAt: null,
          status: 'ok',
          orgSlug: null,
          orgName: null,
        },
      ],
    },
  ],
  missingTypeWarnings: [
    {
      nightKey: '2026-09-02',
      missingKinds: ['refund', 'adjustment'],
      noDrop: false,
    },
  ],
}

const empty: CdrInboundDropsResponse = { drops: [], missingTypeWarnings: [] }

let payload: CdrInboundDropsResponse | 'error' | 'forbidden' | 'hang' = nested

const server = setupServer(
  http.get(`${testApiBase}/api/cdr/inbound-drops`, async () => {
    if (payload === 'hang') {
      await new Promise(() => undefined)
    }
    if (payload === 'forbidden') {
      return HttpResponse.json(
        { type: '/problems/forbidden', title: 'Operator access required', status: 403 },
        { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
      )
    }
    if (payload === 'error') {
      return HttpResponse.json(
        { type: '/problems/internal', title: 'Broken', status: 500 },
        { status: 500, headers: { 'Content-Type': 'application/problem+json' } },
      )
    }
    return HttpResponse.json(payload)
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  payload = nested
})
afterAll(() => server.close())

function renderPage() {
  return renderWithProviders(<AdminSunoInboundRoute />, {
    path: '/admin/suno-inbound',
    initialEntries: ['/admin/suno-inbound'],
  })
}

describe('AdminSunoInboundRoute', () => {
  it('shows loading then nested practice files under the inbound drop', async () => {
    payload = 'hang'
    const { unmount } = renderPage()
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    unmount()

    payload = nested
    renderPage()
    expect(await screen.findByText('patient_report_09_02_2026_02_00_00.csv')).toBeInTheDocument()
    expect(screen.getByText(/Night 2026-09-02: missing Refund, Adjustment/)).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByText('patient_report_09_02_2026_02_00_00.csv'))
    expect(await screen.findByText('1333')).toBeInTheDocument()
    expect(screen.getByText('Arrow')).toBeInTheDocument()
    expect(screen.getByText('Unbound')).toBeInTheDocument()
    expect(screen.getByText('2001')).toBeInTheDocument()
  })

  it('shows empty copy when no drops are in the last 32 days', async () => {
    payload = empty
    renderPage()
    expect(
      await screen.findByText('No inbound CSVs have been split in the last 32 days.'),
    ).toBeInTheDocument()
  })

  it('shows operator copy on 403', async () => {
    payload = 'forbidden'
    renderPage()
    expect(await screen.findByText('Operator access required.')).toBeInTheDocument()
  })

  it('shows generic copy on other load failures', async () => {
    payload = 'error'
    renderPage()
    expect(await screen.findByText('Unable to load inbound drops.')).toBeInTheDocument()
    expect(screen.queryByText('Operator access required.')).not.toBeInTheDocument()
  })
})
