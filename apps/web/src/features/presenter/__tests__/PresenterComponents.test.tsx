import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionSummary } from '../SessionSummary'
import { StartDisplayButton } from '../StartDisplayButton'

const PATIENT = 'b'.repeat(24)

let presentable = true
let sessionsQuery: Record<string, unknown> = {}
const sessionVisits: Array<string | undefined> = []
const presenterValue = {
  session: null,
  startError: null,
  starting: false,
  start: vi.fn(),
  clearStartError: vi.fn(),
  endOpenSession: vi.fn(),
  requestOtherWindowEnd: vi.fn(),
}

vi.mock('../presenterSettings', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  hasPresentableScreens: () => presentable,
}))
vi.mock('../PresenterProvider', () => ({ usePresenter: () => presenterValue }))
vi.mock('../usePresenterSessions', () => ({
  usePresenterSessions: (_patientSlug: string, visitSlug?: string) => {
    sessionVisits.push(visitSlug)
    return sessionsQuery
  },
}))
vi.mock('@/hooks/useOrgContext', () => ({ useOrgContext: () => ({ xOrgContext: undefined }) }))
vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatientVisits: () => ({ data: { items: [] }, isLoading: false, isError: false }),
}))

function wrap(node: React.ReactNode, path = '/') {
  return render(<MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>)
}

beforeEach(() => {
  presentable = true
  sessionsQuery = {}
  sessionVisits.length = 0
})

describe('StartDisplayButton', () => {
  it('is not rendered when no screen is switched on in this build', () => {
    presentable = false
    const { container } = wrap(<StartDisplayButton patientSlug={PATIENT} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('is not offered on the operator’s view of a practice, whose presenter view is a customer route', () => {
    const { container } = wrap(
      <StartDisplayButton patientSlug={PATIENT} />,
      `/admin/orgs/some-org/clinical-review/${PATIENT}`,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('offers Start display, disabled until a visit exists', () => {
    wrap(<StartDisplayButton patientSlug={PATIENT} />)
    expect(screen.getByRole('button', { name: 'Start display' })).toBeDisabled()
  })
})

describe('SessionSummary', () => {
  it('shows a loading state', () => {
    sessionsQuery = { isLoading: true, isError: false, data: undefined }
    wrap(<SessionSummary patientSlug={PATIENT} />)
    expect(screen.getByLabelText('Loading display sessions')).toBeInTheDocument()
  })

  it('shows an error with a retry', () => {
    sessionsQuery = { isLoading: false, isError: true, data: undefined, refetch: vi.fn() }
    wrap(<SessionSummary patientSlug={PATIENT} />)
    expect(screen.getByText('Could not load display sessions.')).toBeInTheDocument()
  })

  it('shows an empty state', () => {
    sessionsQuery = { isLoading: false, isError: false, data: { items: [] } }
    wrap(<SessionSummary patientSlug={PATIENT} />)
    expect(
      screen.getByText('Nothing has been shown on a display for this patient yet.'),
    ).toBeInTheDocument()
  })

  it('lists what was shown and why the session ended', () => {
    sessionsQuery = {
      isLoading: false,
      isError: false,
      data: {
        items: [
          {
            session: {
              slug: 's'.repeat(24),
              status: 'ended',
              patientSlug: PATIENT,
              visit: {
                slug: 'v'.repeat(24),
                scheduledAt: null,
                calendarDate: null,
                appointmentTypeKey: null,
              },
              presenter: { slug: 'p'.repeat(24), displayName: 'Provider' },
              actingAs: { slug: 'a'.repeat(24), displayName: 'Ada Target' },
              startedAt: '2026-11-22T12:00:00.000Z',
              endedAt: '2026-11-22T12:10:00.000Z',
              endReason: 'inactivity_timeout',
              liveScreenKey: null,
            },
            screens: [
              {
                seq: 1,
                screenKey: 'test-a',
                isTestScreen: true,
                readiness: 'ready',
                shownAt: '2026-11-22T12:01:00.000Z',
                hiddenAt: '2026-11-22T12:05:00.000Z',
                durationSeconds: 240,
              },
            ],
          },
        ],
      },
    }
    wrap(<SessionSummary patientSlug={PATIENT} />)
    expect(screen.getByText(/No activity for 60 minutes/)).toBeInTheDocument()
    expect(screen.getByText(/with Provider, acting as Ada Target/)).toBeInTheDocument()
    expect(screen.getByText('Test screen A')).toBeInTheDocument()
  })

  it('names a retired screen by its key and gives Not applicable its own badge', () => {
    sessionsQuery = {
      isLoading: false,
      isError: false,
      data: {
        items: [
          {
            session: {
              slug: 's'.repeat(24),
              status: 'ended',
              patientSlug: PATIENT,
              visit: {
                slug: 'v'.repeat(24),
                scheduledAt: null,
                calendarDate: null,
                appointmentTypeKey: null,
              },
              presenter: { slug: 'p'.repeat(24), displayName: 'Provider' },
              actingAs: null,
              startedAt: '2026-11-22T12:00:00.000Z',
              endedAt: '2026-11-22T12:10:00.000Z',
              endReason: 'provider_end',
              liveScreenKey: null,
            },
            screens: [
              {
                seq: 1,
                screenKey: 'retired-key',
                isTestScreen: false,
                readiness: 'not_applicable',
                shownAt: '2026-11-22T12:01:00.000Z',
                hiddenAt: '2026-11-22T12:05:00.000Z',
                durationSeconds: 240,
              },
            ],
          },
        ],
      },
    }
    wrap(<SessionSummary patientSlug={PATIENT} visitSlug={'v'.repeat(24)} />)
    expect(screen.getByText('retired-key')).toBeInTheDocument()
    expect(screen.getByText('Retired')).toBeInTheDocument()
    expect(screen.getByText('Not applicable')).toBeInTheDocument()
    expect(screen.queryByText('Not ready')).not.toBeInTheDocument()
    expect(sessionVisits.at(-1)).toBe('v'.repeat(24))
  })
})
