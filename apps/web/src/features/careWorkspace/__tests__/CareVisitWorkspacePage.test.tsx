import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CareVisitWorkspaceResponse, CareVisitWorkspaceSectionKey } from '@quiver/types'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CareVisitWorkspacePage } from '../CareVisitWorkspacePage'
import { WORKSPACE_STEP_PLACEHOLDER_COPY } from '../stepRegistry'

const PATIENT_SLUG = 'a'.repeat(24)
const VISIT_SLUG = 'b'.repeat(24)
const OTHER_VISIT_SLUG = 'c'.repeat(24)
const PRIOR_VISIT_SLUG = 'd'.repeat(24)

let gateState = { enabled: true, isLoading: false }
let workspaceQueryState: {
  data: CareVisitWorkspaceResponse | undefined
  isLoading: boolean
  isError: boolean
  error: unknown
  refetch: ReturnType<typeof vi.fn>
}
let patchState = {
  mutateAsync: vi.fn(),
  isPending: false,
  conflict: null as null | {
    code: 'VERSION_CONFLICT'
    sectionKey: CareVisitWorkspaceSectionKey
    currentVersion: number
  },
  clearConflict: vi.fn(),
}
let presenterState: Record<string, unknown>

vi.mock('../useCareVisitWorkspace', () => ({
  useCareVisitWorkspaceGate: () => gateState,
  useCareVisitWorkspace: () => workspaceQueryState,
  usePatchCareVisitWorkspaceSection: () => patchState,
}))

vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatient: () => ({
    data: {
      kind: 'patient',
      patient: {
        slug: PATIENT_SLUG,
        givenName: 'Ada',
        familyName: 'Lovelace',
        displayFullName: 'Ada Lovelace',
        dateOfBirth: '1954-06-15',
      },
      rawPayloadAccess: 'granted',
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/hooks/useOrgContext', () => ({
  useOrgContext: () => ({ xOrgContext: 'practice-slug' }),
}))

vi.mock('@/hooks/usePatientIntake', () => ({
  usePatientVisitIntake: () => ({
    data: {
      status: 'connected',
      assignmentActive: true,
      snapshot: null,
      discrepanciesChecked: false,
      latestSubmittedAt: null,
      discrepancyRecordValues: {},
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}))

vi.mock('@/features/presenter', () => ({
  usePresenter: () => presenterState,
}))

function emptySections(): CareVisitWorkspaceResponse['sections'] {
  return {
    intakeReview: { data: null, version: 0 },
    earCheck: { data: null, version: 0 },
    resultsOutcome: { data: null, version: 0 },
    styleSelection: { data: null, version: 0 },
    coveragePresentation: { data: null, version: 0 },
    baselineGoals: { data: null, version: 0 },
    fitVerification: { data: null, version: 0 },
    firstListen: { data: null, version: 0 },
  }
}

function defaultStepStatuses(): CareVisitWorkspaceResponse['stepStatuses'] {
  return {
    intake: { status: 'not_started' },
    'ear-check': { status: 'not_started' },
    results: { status: 'not_started' },
    selection: { status: 'not_started' },
    coverage: { status: 'not_started' },
    goals: { status: 'not_started' },
    'fit-rem': { status: 'not_started' },
  }
}

function makeWorkspace(
  overrides: Partial<CareVisitWorkspaceResponse> = {},
): CareVisitWorkspaceResponse {
  return {
    workspaceSlug: null,
    patientSlug: PATIENT_SLUG,
    visitSlug: VISIT_SLUG,
    visitDate: '2026-11-30',
    appointmentTypeKey: 'testing',
    appointmentTypeName: 'Hearing Evaluation',
    railMode: 'eval',
    sections: emptySections(),
    stepStatuses: defaultStepStatuses(),
    priorEvaluationContext: null,
    activePriorReferralHold: null,
    priorReferralHoldUnknown: false,
    ...overrides,
  }
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={[`/clinical-review/${PATIENT_SLUG}/visits/${VISIT_SLUG}`]}>
      <CareVisitWorkspacePage patientSlug={PATIENT_SLUG} visitSlug={VISIT_SLUG} />
    </MemoryRouter>,
  )
}

describe('CareVisitWorkspacePage (QVR-268)', () => {
  beforeEach(() => {
    gateState = { enabled: true, isLoading: false }
    workspaceQueryState = {
      data: makeWorkspace(),
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    }
    patchState = {
      mutateAsync: vi.fn(),
      isPending: false,
      conflict: null,
      clearConflict: vi.fn(),
    }
    presenterState = {
      starting: false,
      startError: null,
      clearStartError: vi.fn(),
      session: null,
      state: { liveScreenKey: null, phase: 'idle', held: false, inactivityWarning: false },
      screens: [{ key: 'test-a', name: 'Test screen A', isTestScreen: true }],
      visitChangeBlocked: false,
      start: vi.fn().mockResolvedValue(true),
      show: vi.fn(),
      endSession: vi.fn(),
      closeDisplay: vi.fn(),
      changeVisit: vi.fn(),
      endOpenSession: vi.fn(),
      requestOtherWindowEnd: vi.fn(),
    }
  })

  it('shows unavailable notice when rollout gate is off (AC1c)', () => {
    gateState = { enabled: false, isLoading: false }
    renderPage()
    expect(screen.getByTestId('workspace-unavailable')).toBeInTheDocument()
    expect(screen.queryByTestId('care-visit-workspace')).not.toBeInTheDocument()
  })

  it('mounts the visit workspace route only under customer clinical-review, never under /admin/orgs (AC1b, AC6e)', () => {
    const appSrc = readFileSync(join(__dirname, '..', '..', '..', 'App.tsx'), 'utf8')
    const matches = appSrc.match(/visits\/:visitSlug/g) ?? []
    expect(matches).toHaveLength(1)
    const adminIdx = appSrc.indexOf('path="clinical-review"')
    const routeIdx = appSrc.indexOf('visits/:visitSlug')
    expect(routeIdx).toBeGreaterThan(-1)
    expect(routeIdx).toBeLessThan(adminIdx)
  })

  it('renders header context, all 7 steps, Flo R2 P-6 not_needed label, clickable not_needed step, and FLO268-4 placeholder (AC2a, AC2b, AC2d)', () => {
    workspaceQueryState.data = makeWorkspace({
      stepStatuses: {
        ...defaultStepStatuses(),
        intake: { status: 'done' },
        selection: { status: 'not_needed', reason: 'medical_referral' },
      },
    })
    renderPage()

    expect(screen.getByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument()
    expect(screen.getByText(/DOB/)).toBeInTheDocument()
    expect(screen.getByTestId('workspace-visit-type')).toHaveTextContent('Hearing Evaluation')
    expect(screen.getByTestId('workspace-step-intake')).toHaveTextContent('Done')
    expect(screen.getByTestId('workspace-step-selection')).toHaveTextContent(
      'Not needed today: Referred to a physician after testing',
    )

    // Clicking a not_needed step still opens its panel (non-blocking rail).
    fireEvent.click(screen.getByTestId('workspace-step-selection'))
    expect(screen.getByTestId('workspace-step-panel')).toHaveTextContent('Style Selection')
    expect(screen.getByTestId('workspace-step-placeholder')).toHaveTextContent(
      WORKSPACE_STEP_PLACEHOLDER_COPY,
    )
  })

  it('renders fitting 4-step rail + expanded prior eval, fitting-without-prior 7-step fallback, unmapped banner, and unsupported banner (AC2b, AC2c)', () => {
    workspaceQueryState.data = makeWorkspace({
      appointmentTypeKey: 'fitting',
      appointmentTypeName: 'Hearing Aid Fitting',
      railMode: 'fitting',
      priorEvaluationContext: {
        visitSlug: PRIOR_VISIT_SLUG,
        visitDate: '2026-10-15',
        resultsOutcome: { done: true },
        styleSelection: null,
        coveragePresentation: null,
      },
    })
    const { rerender } = renderPage()
    expect(screen.getByTestId('workspace-step-intake')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-step-fit-rem')).toBeInTheDocument()
    expect(screen.queryByTestId('workspace-step-results')).not.toBeInTheDocument()
    expect(screen.getByTestId('prior-evaluation-body')).toBeInTheDocument()

    // Fitting without prior evaluation falls back to all 7 steps + empty-prior card.
    workspaceQueryState.data = makeWorkspace({
      appointmentTypeKey: 'fitting',
      appointmentTypeName: 'Hearing Aid Fitting',
      railMode: 'fitting',
      priorEvaluationContext: null,
    })
    rerender(
      <MemoryRouter>
        <CareVisitWorkspacePage patientSlug={PATIENT_SLUG} visitSlug={VISIT_SLUG} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('workspace-step-results')).toBeInTheDocument()
    expect(screen.getByText('No earlier Arrow Care evaluation found.')).toBeInTheDocument()

    // Unmapped appointment type shows manager banner and all 7 steps.
    workspaceQueryState.data = makeWorkspace({
      appointmentTypeKey: null,
      appointmentTypeName: null,
      railMode: 'unmapped',
    })
    rerender(
      <MemoryRouter>
        <CareVisitWorkspacePage patientSlug={PATIENT_SLUG} visitSlug={VISIT_SLUG} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('workspace-visit-type')).toHaveTextContent(
      'Unmapped appointment type',
    )
    expect(
      screen.getByText("This appointment type isn't mapped yet. Ask your manager."),
    ).toBeInTheDocument()

    // Unsupported visit type omits rail + prior eval, shows coming-soon banner, keeps presenter bar.
    workspaceQueryState.data = makeWorkspace({
      appointmentTypeKey: 'other',
      appointmentTypeName: 'Admin',
      railMode: 'unsupported',
    })
    rerender(
      <MemoryRouter>
        <CareVisitWorkspacePage patientSlug={PATIENT_SLUG} visitSlug={VISIT_SLUG} />
      </MemoryRouter>,
    )
    expect(screen.getByText('Care workspace coming soon for this visit type')).toBeInTheDocument()
    expect(screen.queryByTestId('workspace-step-rail')).not.toBeInTheDocument()
    expect(screen.getByTestId('workspace-presenter-bar')).toBeInTheDocument()
  })

  it('renders hold badge first and BH268P-5 unknown badge to its right with exact Flo copy and zero step blocking (AC2e, BH268P-5)', () => {
    workspaceQueryState.data = makeWorkspace({
      activePriorReferralHold: {
        visitSlug: PRIOR_VISIT_SLUG,
        visitDate: '2026-10-12',
        source: 'intake_hold',
      },
      priorReferralHoldUnknown: true,
    })
    renderPage()

    const holdBadge = screen.getByTestId('referral-hold-badge')
    const unknownBadge = screen.getByTestId('prior-referral-hold-unknown-badge')
    const helpText = screen.getByTestId('prior-referral-hold-unknown-help')

    expect(holdBadge).toHaveTextContent(/Medical referral hold since/)
    expect(unknownBadge).toHaveTextContent('Earlier referral status unknown')
    expect(helpText).toHaveTextContent(
      "We couldn't read the medical referral notes from an earlier visit. Check earlier visits before starting.",
    )
    // Unknown badge never reveals specific prior visit slugs/dates and sits to the right of the hold badge.
    expect(unknownBadge.textContent).not.toContain(PRIOR_VISIT_SLUG)
    expect(helpText.textContent).not.toContain(PRIOR_VISIT_SLUG)
    expect(
      holdBadge.compareDocumentPosition(unknownBadge) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    // Does not block any step.
    fireEvent.click(screen.getByTestId('workspace-step-ear-check'))
    expect(screen.getByTestId('workspace-step-panel')).toHaveTextContent('Ear Check')
  })

  it('wires presenter bar: start stays on workspace, live quick-show works at any step, and other-visit switch calls changeVisit (AC4a-d)', () => {
    const { rerender } = renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Start display' }))
    expect(presenterState.start).toHaveBeenCalledWith({
      patientSlug: PATIENT_SLUG,
      visitSlug: VISIT_SLUG,
      xOrgContext: 'practice-slug',
    })

    // Matching session live: quick-show works even on a not_needed step.
    presenterState = {
      ...presenterState,
      session: {
        slug: 's'.repeat(24),
        patientSlug: PATIENT_SLUG,
        visitSlug: VISIT_SLUG,
        xOrgContext: 'practice-slug',
      },
    }
    rerender(
      <MemoryRouter>
        <CareVisitWorkspacePage patientSlug={PATIENT_SLUG} visitSlug={VISIT_SLUG} />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Test screen A' }))
    expect(presenterState.show).toHaveBeenCalledWith('test-a')

    // Same patient, different visit: shows switch button calling changeVisit.
    presenterState = {
      ...presenterState,
      session: {
        slug: 's'.repeat(24),
        patientSlug: PATIENT_SLUG,
        visitSlug: OTHER_VISIT_SLUG,
        xOrgContext: 'practice-slug',
      },
    }
    rerender(
      <MemoryRouter>
        <CareVisitWorkspacePage patientSlug={PATIENT_SLUG} visitSlug={VISIT_SLUG} />
      </MemoryRouter>,
    )
    expect(screen.getByText('Presenting another visit')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Switch display to this visit' }))
    expect(presenterState.changeVisit).toHaveBeenCalledWith(VISIT_SLUG)
  })

  it('QVR-222 AC 24 & AC 25 / BH222S-6: shows Record clearance on Intake link ONLY for current-visit intake hold, and shows Referral hold status unknown when unreadable without blocking other steps', () => {
    workspaceQueryState.data = makeWorkspace({
      sections: {
        ...emptySections(),
        intakeReview: {
          data: {
            schemaVersion: 1,
            hold: {
              kind: 'held',
              reasonCode: 'ear_pain_drainage_or_infection',
              note: '',
              recordedAt: '2026-11-30T10:00:00.000Z',
              recordedByDisplayName: 'Pat Example',
              recordedActingAsDisplayName: null,
              updatedAt: '2026-11-30T10:00:00.000Z',
              updatedByDisplayName: 'Pat Example',
              updatedActingAsDisplayName: null,
            },
            review: null,
            history: [],
          },
          version: 1,
        },
      },
    })
    const { rerender } = renderPage()
    // Navigate away from intake, then click header link -> returns to Intake step
    fireEvent.click(screen.getByTestId('workspace-step-selection'))
    expect(screen.getByTestId('workspace-step-panel')).toHaveTextContent('Style Selection')
    const link = screen.getByTestId('header-intake-clearance-link')
    expect(link).toHaveTextContent('Record clearance on Intake')
    fireEvent.click(link)
    expect(screen.getByTestId('workspace-step-panel')).toHaveTextContent('Intake')

    // Carried-forward prior hold must NOT show "Record clearance on Intake"
    workspaceQueryState.data = makeWorkspace({
      activePriorReferralHold: {
        visitSlug: PRIOR_VISIT_SLUG,
        visitDate: '2026-10-15',
        source: 'intake_hold',
      },
    })
    rerender(
      <MemoryRouter initialEntries={[`/clinical-review/${PATIENT_SLUG}/visits/${VISIT_SLUG}`]}>
        <CareVisitWorkspacePage patientSlug={PATIENT_SLUG} visitSlug={VISIT_SLUG} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('referral-hold-badge')).toBeInTheDocument()
    expect(screen.queryByTestId('header-intake-clearance-link')).not.toBeInTheDocument()

    // T10 unreadable intakeReview -> header shows Referral hold status unknown, other steps stay usable
    workspaceQueryState.data = makeWorkspace({
      sections: {
        ...emptySections(),
        intakeReview: { data: null, version: 2, unreadable: true },
      },
    })
    rerender(
      <MemoryRouter initialEntries={[`/clinical-review/${PATIENT_SLUG}/visits/${VISIT_SLUG}`]}>
        <CareVisitWorkspacePage patientSlug={PATIENT_SLUG} visitSlug={VISIT_SLUG} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('current-referral-hold-unknown-badge')).toHaveTextContent(
      'Referral hold status unknown',
    )
    fireEvent.click(screen.getByTestId('workspace-step-selection'))
    expect(screen.getByTestId('workspace-step-panel')).toHaveTextContent('Style Selection')
  })
})
