import AdminSunoInboundRoute from '@/routes/admin/suno-inbound/index'
import { inboxPresenceForDrop, isDropInInbox } from '@/routes/admin/suno-inbound/inboxPresence'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { CdrInboundDropsResponse, CdrInboundInboxResponse } from '@quiver/types'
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
  missingTypeWarnings: [],
  truncated: false,
  listedCount: 1,
}

const empty: CdrInboundDropsResponse = {
  drops: [],
  missingTypeWarnings: [],
  truncated: false,
  listedCount: 0,
}

const emptyInbox: CdrInboundInboxResponse = {
  configured: true,
  objects: [],
  truncated: false,
  listedCount: 0,
}

const unconfiguredInbox: CdrInboundInboxResponse = {
  configured: false,
  objects: [],
  truncated: false,
  listedCount: 0,
}

const orphanInbox: CdrInboundInboxResponse = {
  configured: true,
  objects: [
    {
      key: 'partners/suno/inbound/refund_report_09_02_2026_02_00_00.csv',
      size: 20,
      lastModified: '2026-09-02T02:20:00.000Z',
      versionId: 'orphan-v',
    },
  ],
  truncated: false,
  listedCount: 1,
}

let payload: CdrInboundDropsResponse | 'error' | 'forbidden' | 'hang' = nested
let inboxPayload: CdrInboundInboxResponse | 'error' | 'hang' | 'unconfigured' = emptyInbox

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
  http.get(`${testApiBase}/api/cdr/inbound-inbox`, async () => {
    if (inboxPayload === 'hang') {
      await new Promise(() => undefined)
    }
    if (inboxPayload === 'error') {
      return HttpResponse.json(
        { type: '/problems/internal', title: 'Broken', status: 500 },
        { status: 500, headers: { 'Content-Type': 'application/problem+json' } },
      )
    }
    if (inboxPayload === 'unconfigured') {
      return HttpResponse.json(unconfiguredInbox)
    }
    return HttpResponse.json(inboxPayload)
  }),
  http.get(`${testApiBase}/api/cdr/sage-export-allowlist`, () =>
    HttpResponse.json({ entries: [] }),
  ),
  http.put(`${testApiBase}/api/cdr/sage-export-allowlist`, async ({ request }) => {
    const body = (await request.json()) as { orgSlugs?: string[] }
    return HttpResponse.json({
      entries: (body.orgSlugs ?? []).map((orgSlug) => ({
        orgSlug,
        orgName: orgSlug,
        ehrPracticeId: '1333',
        publishable: true,
      })),
    })
  }),
  http.get(`${testApiBase}/api/cdr/sage-export-publishes`, () =>
    HttpResponse.json({ publishes: [] }),
  ),
  http.get(`${testApiBase}/api/orgs`, () =>
    HttpResponse.json([
      {
        id: 2,
        slug: 'arrow-clinic',
        name: 'Arrow Clinic',
        type: 2,
        isHipaaCe: true,
        ehrSystem: 1,
        ehrPracticeId: '1333',
        isPracticeGroup: false,
        deactivatedAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        userCount: 1,
        locationCount: 1,
      },
    ]),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  payload = nested
  inboxPayload = emptyInbox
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
    expect(screen.getByText('Loading split log…')).toBeInTheDocument()
    unmount()

    payload = nested
    renderPage()
    expect(await screen.findByText('patient_report_09_02_2026_02_00_00.csv')).toBeInTheDocument()
    expect(screen.queryByText(/missing Refund, Adjustment/)).not.toBeInTheDocument()
    expect(screen.getByText('archived')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByText('patient_report_09_02_2026_02_00_00.csv'))
    expect(await screen.findByText('1333')).toBeInTheDocument()
    expect(screen.getByText('Arrow')).toBeInTheDocument()
    expect(screen.getByText('Unbound')).toBeInTheDocument()
    expect(screen.getByText('2001')).toBeInTheDocument()
  })

  it('shows empty copy when no drops are in the last 90 days', async () => {
    payload = empty
    renderPage()
    expect(
      await screen.findByText('No inbound CSVs have been split in the last 90 days.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Inbox is clear — ok objects have been archived.')).toBeInTheDocument()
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
      truncated: false,
      listedCount: 1,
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
      truncated: false,
      listedCount: 1,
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

  it('renders the split log when the inbox List fails', async () => {
    inboxPayload = 'error'
    renderPage()
    expect(await screen.findByText('patient_report_09_02_2026_02_00_00.csv')).toBeInTheDocument()
    expect(
      screen.getByText(/Unable to load the live inbox. The split log below is still available./),
    ).toBeInTheDocument()
    expect(screen.queryByText('archived')).not.toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('shows unconfigured inbox copy without inventing objects from the split log', async () => {
    inboxPayload = 'unconfigured'
    renderPage()
    expect(await screen.findByText(/File relay is not configured/)).toBeInTheDocument()
    expect(screen.getByText('patient_report_09_02_2026_02_00_00.csv')).toBeInTheDocument()
    expect(screen.queryByText('archived')).not.toBeInTheDocument()
  })

  it('lists an orphan inbox key that has no drop', async () => {
    inboxPayload = orphanInbox
    renderPage()
    expect(
      await screen.findByText('partners/suno/inbound/refund_report_09_02_2026_02_00_00.csv'),
    ).toBeInTheDocument()
    expect(screen.getByText('patient_report_09_02_2026_02_00_00.csv')).toBeInTheDocument()
    expect(screen.getByText('archived')).toBeInTheDocument()
  })

  it('shows the Sage allowlist empty copy without a portfolio-graph hint', async () => {
    renderPage()
    expect(
      await screen.findByText(/Allowlist is empty — the publisher will write no outbound objects/),
    ).toBeInTheDocument()
    expect(screen.queryByText(/portfolio/i)).not.toBeInTheDocument()
    expect(screen.getByText('Sage export')).toBeInTheDocument()
  })

  it('shows a noDrop warning after grace and not a per-kind missing list', async () => {
    payload = {
      drops: [],
      missingTypeWarnings: [
        { nightKey: '2026-09-02', missingKinds: ['patient', 'sale'], noDrop: true },
      ],
      truncated: false,
      listedCount: 0,
    }
    renderPage()
    expect(
      await screen.findByText(/Night 2026-09-02: no nightly drop after the grace window/),
    ).toBeInTheDocument()
    expect(screen.queryByText(/missing Patient/)).not.toBeInTheDocument()
  })

  it('lists missing kinds when some types arrived (noDrop false)', async () => {
    payload = {
      drops: [],
      missingTypeWarnings: [
        {
          nightKey: '2026-09-02',
          missingKinds: ['refund', 'hearing_aid'],
          noDrop: false,
        },
      ],
      truncated: false,
      listedCount: 0,
    }
    renderPage()
    expect(await screen.findByText(/Night 2026-09-02: missing Refund, Hearing aid/)).toBeInTheDocument()
    expect(screen.queryByText(/Did Suno/)).not.toBeInTheDocument()
  })

  it('shows a truncated banner when the split log is capped', async () => {
    payload = {
      ...nested,
      truncated: true,
      listedCount: 405,
    }
    renderPage()
    expect(await screen.findByText('Split log truncated at 1 of 405.')).toBeInTheDocument()
  })
})

describe('inboxPresenceForDrop', () => {
  it('is unknown when inbox is loading, failed, or unconfigured', () => {
    const drop = {
      sourceKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      sourceVersionId: 'v1',
    }
    expect(inboxPresenceForDrop(drop, undefined)).toBe('unknown')
    expect(inboxPresenceForDrop(drop, { configured: false, objects: [] })).toBe('unknown')
  })

  it('is archived only when List succeeded and the object is gone', () => {
    expect(
      inboxPresenceForDrop(
        {
          sourceKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
          sourceVersionId: 'v1',
        },
        { configured: true, objects: [] },
      ),
    ).toBe('archived')
  })
})

describe('isDropInInbox', () => {
  it('matches key only when versionId is null (prod ListBucket path)', () => {
    expect(
      isDropInInbox(
        {
          sourceKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
          sourceVersionId: 'v1',
        },
        [
          {
            key: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
            size: 10,
            lastModified: '2026-09-02T02:00:00.000Z',
            versionId: null,
          },
        ],
      ),
    ).toBe(true)
  })

  it('is false for an archived ok drop whose object is gone', () => {
    expect(
      isDropInInbox(
        {
          sourceKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
          sourceVersionId: 'v1',
        },
        [],
      ),
    ).toBe(false)
  })

  it('matches key+version when the inbox object has a version', () => {
    expect(
      isDropInInbox(
        {
          sourceKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
          sourceVersionId: 'v1',
        },
        [
          {
            key: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
            size: 10,
            lastModified: '2026-09-02T02:00:00.000Z',
            versionId: 'v1',
          },
        ],
      ),
    ).toBe(true)
    expect(
      isDropInInbox(
        {
          sourceKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
          sourceVersionId: 'v1',
        },
        [
          {
            key: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
            size: 10,
            lastModified: '2026-09-02T02:00:00.000Z',
            versionId: 'other',
          },
        ],
      ),
    ).toBe(false)
  })
})
