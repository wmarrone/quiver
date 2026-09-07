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
      deliveryId: '2026_09_02_02_00_00',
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
          splitS3Key: 'cdr/suno/split/1333/patient/2026_09_02_02_00_00_v1.csv',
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
          splitS3Key: 'cdr/suno/split/2001/patient/2026_09_02_02_00_00_v1.csv',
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

  it('expands an ok hearing-aid drop to practice files', async () => {
    payload = {
      drops: [
        {
          slug: 'hadropxxxxxxxxxxxxxxxx',
          sourceKey:
            'partners/suno/inbound/uploads/hearing aid/hearing aid_report_09_04_2026_04_02_40.csv',
          sourceVersionId: 'ha-space',
          kind: 'hearing_aid',
          deliveryId: '2026_09_04_04_02_40',
          objectBytes: 80,
          rowCount: 2,
          rowsUnassigned: 0,
          rowsMalformed: 0,
          practiceCount: 2,
          status: 'ok',
          failureReason: null,
          receivedAt: '2026-09-04T04:10:00.000Z',
          splitFinishedAt: '2026-09-04T04:11:00.000Z',
          countMismatch: false,
          files: [
            {
              slug: 'hafilexxxxxxxxxxxxxxxx',
              sunoPracticeId: '1333',
              kind: 'hearing_aid',
              splitS3Key: 'cdr/suno/split/1333/hearing_aid/2026_09_04_04_02_40_ha-space.csv',
              rowCount: 1,
              minSourceUpdatedAt: '2026-09-01T12:00:00.000Z',
              maxSourceUpdatedAt: '2026-09-01T12:00:00.000Z',
              status: 'ok',
              orgSlug: null,
              orgName: null,
            },
          ],
        },
      ],
      missingTypeWarnings: [],
    }
    renderPage()
    expect(await screen.findByText('hearing aid_report_09_04_2026_04_02_40.csv')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByText('hearing aid_report_09_04_2026_04_02_40.csv'))
    expect(await screen.findByText('1333')).toBeInTheDocument()
    expect(screen.getByText('Unbound')).toBeInTheDocument()
    expect(screen.queryByText(/Parked hearing-aid report/)).not.toBeInTheDocument()
  })

  it('shows the parked sentence for a legacy parked drop', async () => {
    payload = {
      drops: [
        {
          slug: 'parkedxxxxxxxxxxxxxxxx',
          sourceKey: 'partners/suno/inbound/hearing_aid_report_09_01_2026_02_00_58.csv',
          sourceVersionId: 'old',
          kind: 'hearing_aid',
          deliveryId: '2026_09_01_02_00_58',
          objectBytes: 40,
          rowCount: 1,
          rowsUnassigned: 0,
          rowsMalformed: 0,
          practiceCount: 0,
          status: 'parked',
          failureReason: null,
          receivedAt: '2026-09-01T02:10:00.000Z',
          splitFinishedAt: '2026-09-01T02:11:00.000Z',
          countMismatch: false,
          files: [],
        },
      ],
      missingTypeWarnings: [],
    }
    renderPage()
    expect(await screen.findByText('hearing_aid_report_09_01_2026_02_00_58.csv')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByText('hearing_aid_report_09_01_2026_02_00_58.csv'))
    expect(
      await screen.findByText(/Parked hearing-aid report — no practice files written/),
    ).toBeInTheDocument()
  })

  it('shows generic copy on other load failures', async () => {
    payload = 'error'
    renderPage()
    expect(await screen.findByText('Unable to load inbound drops.')).toBeInTheDocument()
    expect(screen.queryByText('Operator access required.')).not.toBeInTheDocument()
  })
})
