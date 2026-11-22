import { fireEvent, render, screen } from '@testing-library/react'
import { TEST_SCREENS, initialProviderState, type PresentableScreen } from '@quiver/care-presenter'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { PresenterView } from '../PresenterView'

const PATIENT = 'b'.repeat(24)
const VISIT = 'd'.repeat(24)

const base = TEST_SCREENS[0]!
const screens: PresentableScreen[] = [
  { ...base, key: 'ready-screen', name: 'Ready screen', readiness: () => 'ready' },
  { ...base, key: 'not-ready-screen', name: 'Not ready screen', readiness: () => 'not_ready' },
  {
    ...base,
    key: 'na-screen',
    name: 'Not applicable screen',
    readiness: () => 'not_applicable',
  },
]

const presenterValue = {
  session: {
    slug: 's'.repeat(24),
    patientSlug: PATIENT,
    visitSlug: VISIT,
    appointmentTypeKey: null,
    xOrgContext: undefined,
    label: { givenName: 'Test', familyName: 'Person', dateOfBirth: '1950-01-02' },
    nonce: 'n'.repeat(32),
    marker: 'K7M2',
  },
  state: { ...initialProviderState(0), phase: 'paired' as const },
  screens,
  screenData: {},
  patientChangePending: false,
  visitChangeBlocked: false,
  lastEnded: null as {
    patientSlug: string
    visitSlug: string
    reason: 'visit_change'
  } | null,
  show: vi.fn(),
  step: vi.fn(),
  endSession: vi.fn(),
  closeDisplay: vi.fn(),
  reopenWall: vi.fn(),
  changeVisit: vi.fn(),
  confirmPatientChange: vi.fn(),
  endForVisitChange: vi.fn(),
  returnToPatient: vi.fn(),
}

vi.mock('../PresenterProvider', () => ({ usePresenter: () => presenterValue }))
vi.mock('../SessionSummary', () => ({
  SessionSummary: ({ visitSlug }: { visitSlug?: string }) => (
    <div data-testid="summary-visit">{visitSlug}</div>
  ),
}))
vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatientVisits: () => ({
    data: {
      items: [
        {
          slug: VISIT,
          scheduledAt: '2026-11-22T15:00:00.000Z',
          appointmentType: null,
        },
      ],
    },
  }),
}))

function view() {
  return render(
    <MemoryRouter>
      <PresenterView patientSlug={PATIENT} />
    </MemoryRouter>,
  )
}

describe('PresenterView', () => {
  it('shows the patient’s name, date of birth, and visit (AC-24)', () => {
    view()
    expect(screen.getByRole('heading', { name: /Display for Test Person/ })).toBeInTheDocument()
    expect(screen.getByTestId('presenter-context').textContent).toMatch(/Date of birth/)
    expect(screen.getByTestId('presenter-context').textContent).toMatch(
      /Date of birth\s+1\/2\/(19)?50/,
    )
    expect(screen.getByTestId('presenter-context').textContent).toMatch(/Visit/)
  })

  it('shows all three readiness states, and does not call Not applicable "Not ready" (AC-06)', () => {
    view()
    const within = (key: string) => screen.getByTestId(`screen-${key}`).textContent ?? ''
    expect(within('ready-screen')).toContain('Ready')
    expect(within('not-ready-screen')).toContain('Not ready')
    expect(within('na-screen')).toContain('Not applicable')
    expect(within('na-screen')).not.toContain('Not ready')
  })

  it('labels Next and Previous, and disables Previous at the start of the list', () => {
    view()
    expect(screen.getByRole('button', { name: 'Start of list' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Next: Ready screen' })).toBeEnabled()
  })

  it('scopes the post-end list to the visit that ended', () => {
    const saved = presenterValue.session
    presenterValue.session = null as never
    presenterValue.lastEnded = {
      patientSlug: PATIENT,
      visitSlug: VISIT,
      reason: 'visit_change',
    }
    view()
    expect(screen.getByTestId('summary-visit').textContent).toBe(VISIT)
    presenterValue.session = saved
    presenterValue.lastEnded = null
  })

  it('does not title a not-applicable screen as not ready', () => {
    view()
    const row = screen.getByTestId('screen-na-screen')
    fireEvent.click(row.querySelector('button')!)
    expect(screen.getByTestId('show-anyway').textContent).toContain(
      'Not applicable screen is not applicable for this visit',
    )
    expect(screen.getByTestId('show-anyway').textContent).not.toContain(
      'is not ready for this visit',
    )
  })

  it('does not say patient information is visible while the display is held blank', () => {
    const state = presenterValue.state as { phase: string }
    state.phase = 'live'
    presenterValue.patientChangePending = true
    try {
      view()
      expect(
        screen.getByText('Display is blank while you are on another patient'),
      ).toBeInTheDocument()
      expect(screen.queryByTestId('patient-info-visible')).not.toBeInTheDocument()
    } finally {
      state.phase = 'paired'
      presenterValue.patientChangePending = false
    }
  })

  it('tells the provider to make the display full screen (Flo-12)', () => {
    view()
    expect(screen.getByTestId('fullscreen-warning').textContent).toMatch(/full screen/i)
  })
})
