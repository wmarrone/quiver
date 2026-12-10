import { ApiError, type ApiClient } from '@quiver/api-client'
import type {
  CareVisitWorkspaceResponse,
  ResultsOutcomeSection,
  UnaidedResultsCounselingDto,
} from '@quiver/types'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatDate } from '@/lib/format'
import { ResultsStepPanel } from '../ResultsStepPanel'
import { unaidedResultsStore } from '../unaidedResultsStore'

const PATIENT_SLUG = 'a'.repeat(24)
const VISIT_SLUG = 'b'.repeat(24)
const PRIOR_VISIT_SLUG = 'c'.repeat(24)

const mockGetVisitUnaidedResults = vi.fn()
const mockPresenterShow = vi.fn()
let presenterSession: { patientSlug: string; visitSlug: string } | null = null

const mockApiClient = {
  cdr: {
    getVisitUnaidedResults: (...args: unknown[]) => mockGetVisitUnaidedResults(...args),
  },
} as unknown as ApiClient

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => mockApiClient,
}))

vi.mock('@/hooks/useOrgContext', () => ({
  useOrgContext: () => ({ xOrgContext: 'practice-slug' }),
}))

vi.mock('@/hooks/useClinicalPhiQueryEnabled', () => ({
  useClinicalPhiQueryEnabled: () => true,
  useClinicalPracticeKey: () => 'practice-slug',
}))

vi.mock('../useCareVisitWorkspace', () => ({
  useCareVisitWorkspaceGate: () => ({ enabled: true, isLoading: false }),
}))

vi.mock('@/features/presenter', () => ({
  usePresenter: () => ({
    session: presenterSession,
    show: mockPresenterShow,
  }),
}))

function makeDto(
  overrides: Partial<UnaidedResultsCounselingDto> = {},
): UnaidedResultsCounselingDto {
  return {
    measuredOnVisitDate: true,
    measuredDate: '2026-11-30',
    audiogramAvailable: true,
    splWithheld: false,
    score: {
      kind: 'asi',
      value: 74,
      scaleMax: 100,
      wallLabel: 'Your Speech Access Score',
    },
    perEarImpact: [
      { ear: 'left', severityLabel: 'Mild' },
      { ear: 'right', severityLabel: null },
    ],
    providerMeta: {
      measureSlug: 'msr-001',
      noahSource: 'noah_es_api',
      perEarClinical: {
        left: {
          pta4DbHl: 32.5,
          severityLabel: 'Mild',
          asiPercent: 78,
          strictSiiPercent: 76,
          coverage: 1,
        },
        right: {
          pta4DbHl: null,
          severityLabel: null,
          asiPercent: null,
          strictSiiPercent: null,
          coverage: 0.5,
        },
      },
      binauralAsiPercent: 74,
      binauralStrictSiiPercent: 72,
      binauralCoverage: 1,
      asymmetryFlag: null,
      withheldSplCount: 0,
      withheldUnknownUnitCount: 0,
      withheldSplNote: null,
      intakeChiefConcern: null,
      asiIssues: [],
    },
    ...overrides,
  }
}

function makeWorkspace(
  overrides: Partial<CareVisitWorkspaceResponse> = {},
): CareVisitWorkspaceResponse {
  return {
    workspaceSlug: 'w'.repeat(24),
    patientSlug: PATIENT_SLUG,
    visitSlug: VISIT_SLUG,
    visitDate: '2026-11-30',
    appointmentTypeKey: 'testing',
    appointmentTypeName: 'Hearing Evaluation',
    railMode: 'eval',
    sections: {
      intakeReview: { data: null, version: 0 },
      earCheck: { data: null, version: 0 },
      resultsOutcome: { data: null, version: 0 },
      styleSelection: { data: null, version: 0 },
      coveragePresentation: { data: null, version: 0 },
      baselineGoals: { data: null, version: 0 },
      fitVerification: { data: null, version: 0 },
      firstListen: { data: null, version: 0 },
    },
    stepStatuses: {
      intake: { status: 'not_started' },
      'ear-check': { status: 'not_started' },
      results: { status: 'not_started' },
      selection: { status: 'not_started' },
      coverage: { status: 'not_started' },
      goals: { status: 'not_started' },
      'fit-rem': { status: 'not_started' },
    },
    priorEvaluationContext: null,
    activePriorReferralHold: null,
    priorReferralHoldUnknown: false,
    hasLaterVisitTakenPlace: false,
    capabilities: {
      canRecordReferralHold: true,
      canEditReferralHold: true,
      canMarkIntakeReviewed: true,
      canClearReferralHold: true,
      canRemoveReferralInError: true,
    },
    ...overrides,
  }
}

describe('ResultsStepPanel & CounselingOutcomeForm (QVR-224-AC1b..c, AC3, AC6a..c, AC7a)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    presenterSession = null
    unaidedResultsStore.clearAll()
    mockGetVisitUnaidedResults.mockResolvedValue(makeDto())
  })

  afterEach(() => {
    unaidedResultsStore.clearAll()
  })

  it('renders provider-only clinical summary, Flo verbatim unconfigured asymmetry & intake tie-back, and refresh/show controls', async () => {
    presenterSession = { patientSlug: PATIENT_SLUG, visitSlug: VISIT_SLUG }
    render(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace()}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={vi.fn()}
      />,
    )

    await waitFor(() => expect(screen.getByTestId('unaided-clinical-summary')).toBeInTheDocument())
    expect(screen.getByTestId('provider-asi-badge')).toHaveTextContent('ASI 74%')
    expect(screen.getByTestId('provider-ear-pta-summary')).toHaveTextContent(
      'Left ear: 32.5 dB HL (Mild)',
    )
    expect(screen.getByTestId('provider-ear-pta-summary')).toHaveTextContent(
      'Right ear: Unavailable',
    )
    expect(screen.getByTestId('provider-asymmetry-unconfigured')).toHaveTextContent(
      'Asymmetry check not set up yet. Review the audiogram.',
    )
    expect(screen.getByTestId('provider-intake-tieback')).toHaveTextContent(
      'No intake concern recorded in Arrow Care yet.',
    )
    expect(screen.queryByTestId('present-earlier-toggle')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('show-p02-on-display'))
    expect(mockPresenterShow).toHaveBeenCalledWith('p02-unaided-results')

    fireEvent.click(screen.getByTestId('refresh-unaided-results'))
    await waitFor(() => expect(mockGetVisitUnaidedResults).toHaveBeenCalledTimes(2))
  })

  it('renders earlier-audiogram opt-in switch (AC1b), withheld-SPL empty warning (AC3), and 403 permission error (AC7a)', async () => {
    mockGetVisitUnaidedResults.mockResolvedValueOnce(
      makeDto({ measuredOnVisitDate: false, measuredDate: '2026-09-14' }),
    )
    const { unmount } = render(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace()}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={vi.fn()}
      />,
    )

    await waitFor(() => expect(screen.getByTestId('present-earlier-toggle')).toBeInTheDocument())
    const toggle = screen.getByLabelText('Present results from September 2026') as HTMLInputElement
    expect(toggle.checked).toBe(false)
    fireEvent.click(toggle)
    expect(toggle.checked).toBe(true)
    unmount()

    // SPL-only empty state
    unaidedResultsStore.clearAll()
    mockGetVisitUnaidedResults.mockResolvedValueOnce(
      makeDto({
        audiogramAvailable: false,
        splWithheld: true,
        score: null,
        perEarImpact: [],
        providerMeta: {
          ...makeDto().providerMeta,
          withheldSplCount: 4,
          withheldSplNote: '4 points withheld (dB SPL).',
        },
      }),
    )
    const { unmount: unmountSpl } = render(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace()}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={vi.fn()}
      />,
    )
    await waitFor(() => expect(screen.getByTestId('unaided-results-empty')).toBeInTheDocument())
    expect(screen.getByTestId('unaided-spl-warning')).toHaveTextContent(
      '4 points withheld (dB SPL).',
    )
    unmountSpl()

    // 403 permission error
    unaidedResultsStore.clearAll()
    mockGetVisitUnaidedResults.mockRejectedValueOnce(
      new ApiError({ type: 'urn:quiver:problem:forbidden', title: 'Forbidden', status: 403 }),
    )
    render(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace()}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={vi.fn()}
      />,
    )
    await waitFor(() => expect(screen.getByTestId('unaided-results-error')).toBeInTheDocument())
    expect(screen.getByTestId('unaided-results-error')).toHaveTextContent('Access restricted')
  })

  it('shows asymmetry warning, asiIssues, generic error, loading skeleton, and fail-closed later-visit lock when omitted', async () => {
    // Pending fetch shows loading skeleton.
    let resolvePending!: (dto: UnaidedResultsCounselingDto) => void
    mockGetVisitUnaidedResults.mockImplementationOnce(
      () =>
        new Promise<UnaidedResultsCounselingDto>((resolve) => {
          resolvePending = resolve
        }),
    )
    const onSave = vi.fn().mockRejectedValueOnce(
      new ApiError({
        type: 'urn:quiver:problem:bad-request',
        title: 'Bad Request',
        status: 400,
        detail: 'Referral removal reason is required.',
      }),
    )

    const { rerender } = render(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace({ hasLaterVisitTakenPlace: undefined })}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={onSave}
      />,
    )
    expect(screen.getByTestId('unaided-results-loading')).toBeInTheDocument()

    resolvePending(
      makeDto({
        providerMeta: {
          ...makeDto().providerMeta,
          asymmetryFlag: true,
          intakeChiefConcern: 'Trouble hearing grandchildren in restaurants',
          asiIssues: [
            { code: 'partial_frequency', severity: 'warning', message: 'Missing 6 kHz threshold.' },
          ],
        },
      }),
    )
    await waitFor(() =>
      expect(screen.getByTestId('provider-asymmetry-warning')).toBeInTheDocument(),
    )
    expect(screen.getByTestId('provider-intake-tieback')).toHaveTextContent(
      'Trouble hearing grandchildren in restaurants',
    )
    expect(screen.getByTestId('provider-asi-issues')).toHaveTextContent('Missing 6 kHz threshold.')

    // Submit error renders inline alert; 409 conflict stays silent (delegated to workspace banner).
    fireEvent.change(screen.getByTestId('outcome-select'), {
      target: { value: 'proceedsToRecommendation' },
    })
    fireEvent.click(screen.getByTestId('outcome-save-button'))
    await waitFor(() =>
      expect(screen.getByTestId('outcome-submit-error')).toHaveTextContent(
        'Referral removal reason is required.',
      ),
    )

    onSave.mockRejectedValueOnce(
      new ApiError({
        type: 'urn:quiver:problem:conflict',
        title: 'Conflict',
        status: 409,
        code: 'VERSION_CONFLICT',
      }),
    )
    fireEvent.click(screen.getByTestId('outcome-save-button'))
    await waitFor(() =>
      expect(screen.queryByTestId('outcome-submit-error')).not.toBeInTheDocument(),
    )

    // Omitted hasLaterVisitTakenPlace fails closed -> "Referral entered in error" not offered.
    rerender(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace({
          hasLaterVisitTakenPlace: undefined,
          sections: {
            ...makeWorkspace().sections,
            resultsOutcome: {
              data: {
                schemaVersion: 1,
                outcome: 'medicalReferral',
                reasonCode: 'asymmetric_or_one_sided_hearing_loss',
                summaryNote: null,
                medicalClearanceReceived: false,
                referralRemovedReason: null,
              },
              version: 1,
            },
          },
        })}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={onSave}
      />,
    )
    fireEvent.change(screen.getByTestId('outcome-select'), {
      target: { value: 'proceedsToRecommendation' },
    })
    expect(screen.queryByLabelText('Referral entered in error')).not.toBeInTheDocument()
  })

  it('AC6a & AC6b: enforces closed reason + note for Other, and shows carried-forward clearance checkbox ONLY for an earlier-visit hold', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    // Same-visit medicalReferral hold with NO prior hold: checkbox MUST NOT show.
    const sameVisitHold: ResultsOutcomeSection = {
      schemaVersion: 1,
      outcome: 'medicalReferral',
      reasonCode: 'asymmetric_or_one_sided_hearing_loss',
      summaryNote: null,
      medicalClearanceReceived: false,
      referralRemovedReason: null,
    }
    const { rerender } = render(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace({
          sections: {
            ...makeWorkspace().sections,
            resultsOutcome: { data: sameVisitHold, version: 1 },
          },
          activePriorReferralHold: null,
        })}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={onSave}
      />,
    )
    expect(screen.queryByTestId('prior-referral-clearance-checkbox')).not.toBeInTheDocument()

    // Carried-forward hold from earlier visit: checkbox shows with Flo's exact date label and defaults unchecked.
    rerender(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace({
          activePriorReferralHold: {
            visitSlug: PRIOR_VISIT_SLUG,
            visitDate: '2026-10-15',
            source: 'results_referral',
          },
        })}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={onSave}
      />,
    )
    const expectedLabel = `Medical clearance received for the referral on ${formatDate('2026-10-15')}`
    const cb = screen.getByLabelText(expectedLabel) as HTMLInputElement
    expect(cb.checked).toBe(false)

    // Selecting Deferred -> Other requires non-empty summary note.
    fireEvent.change(screen.getByTestId('outcome-select'), { target: { value: 'deferred' } })
    fireEvent.change(screen.getByTestId('outcome-reason-select'), { target: { value: 'other' } })
    expect(screen.getByTestId('outcome-save-button')).toBeDisabled()

    fireEvent.change(screen.getByTestId('outcome-summary-note'), {
      target: { value: 'Patient traveling next week' },
    })
    fireEvent.click(cb)
    expect(screen.getByTestId('outcome-save-button')).not.toBeDisabled()
    fireEvent.click(screen.getByTestId('outcome-save-button'))

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        schemaVersion: 1,
        outcome: 'deferred',
        reasonCode: 'other',
        summaryNote: 'Patient traveling next week',
        medicalClearanceReceived: true,
        referralRemovedReason: null,
      }),
    )
  })

  it('AC6c (FLO224P-7, FLO224P-7a, Bob d8047d9a #1): enforces removal prompt, locks entered_in_error on later visit, and preserves saved markers on later note edits', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const savedReferral: ResultsOutcomeSection = {
      schemaVersion: 1,
      outcome: 'medicalReferral',
      reasonCode: 'asymmetric_or_one_sided_hearing_loss',
      summaryNote: null,
      medicalClearanceReceived: false,
      referralRemovedReason: null,
    }

    // 1) No later visit: both answers offered, Save disabled until one is picked.
    const { rerender } = render(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace({
          hasLaterVisitTakenPlace: false,
          sections: {
            ...makeWorkspace().sections,
            resultsOutcome: { data: savedReferral, version: 1 },
          },
        })}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={onSave}
      />,
    )

    fireEvent.change(screen.getByTestId('outcome-select'), {
      target: { value: 'proceedsToRecommendation' },
    })
    expect(screen.getByText('Why is the referral being removed?')).toBeInTheDocument()
    expect(screen.getByLabelText('Referral entered in error')).toBeInTheDocument()
    expect(screen.getByLabelText('Medical clearance received')).toBeInTheDocument()
    expect(screen.getByTestId('outcome-save-button')).toBeDisabled()

    fireEvent.click(screen.getByLabelText('Referral entered in error'))
    fireEvent.click(screen.getByTestId('outcome-save-button'))
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: null,
        medicalClearanceReceived: false,
        referralRemovedReason: 'entered_in_error',
      }),
    )

    // 2) Later visit has taken place: "Referral entered in error" is NOT offered.
    onSave.mockClear()
    rerender(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace({
          hasLaterVisitTakenPlace: true,
          sections: {
            ...makeWorkspace().sections,
            resultsOutcome: { data: savedReferral, version: 2 },
          },
        })}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={onSave}
      />,
    )
    fireEvent.change(screen.getByTestId('outcome-select'), {
      target: { value: 'proceedsToRecommendation' },
    })
    expect(screen.queryByLabelText('Referral entered in error')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Medical clearance received')).toBeInTheDocument()

    // 3) Bob d8047d9a #1: note edit after BOTH saved removal answers preserves the marker line & payload field.
    for (const [savedReason, markerTestId, markerText] of [
      ['entered_in_error', 'referral-removed-marker', 'Referral removed: entered in error'],
      ['clearance_received', 'medical-clearance-marker', 'Medical clearance received'],
    ] as const) {
      onSave.mockClear()
      const savedAfterRemoval: ResultsOutcomeSection = {
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: 'Initial note',
        medicalClearanceReceived: false,
        referralRemovedReason: savedReason,
      }
      rerender(
        <ResultsStepPanel
          patientSlug={PATIENT_SLUG}
          visitSlug={VISIT_SLUG}
          workspace={makeWorkspace({
            hasLaterVisitTakenPlace: true,
            sections: {
              ...makeWorkspace().sections,
              resultsOutcome: {
                data: savedAfterRemoval,
                version: savedReason === 'entered_in_error' ? 3 : 4,
              },
            },
          })}
          sectionKey="resultsOutcome"
          saving={false}
          onSaveSection={onSave}
        />,
      )
      expect(screen.getByTestId(markerTestId)).toHaveTextContent(markerText)
      fireEvent.change(screen.getByTestId('outcome-summary-note'), {
        target: { value: 'Updated clinical note' },
      })
      fireEvent.click(screen.getByTestId('outcome-save-button'))
      await waitFor(() =>
        expect(onSave).toHaveBeenCalledWith({
          schemaVersion: 1,
          outcome: 'proceedsToRecommendation',
          reasonCode: null,
          summaryNote: 'Updated clinical note',
          medicalClearanceReceived: false,
          referralRemovedReason: savedReason,
        }),
      )
    }

    // 4) Switching back to medicalReferral clears referralRemovedReason and submits medicalReferral; errors display cleanly.
    onSave.mockRejectedValueOnce(new Error('network blip'))
    fireEvent.change(screen.getByTestId('outcome-select'), { target: { value: 'medicalReferral' } })
    fireEvent.change(screen.getByTestId('outcome-reason-select'), {
      target: { value: 'asymmetric_or_one_sided_hearing_loss' },
    })
    fireEvent.click(screen.getByTestId('outcome-save-button'))
    await waitFor(() =>
      expect(screen.getByTestId('outcome-submit-error')).toHaveTextContent(
        'Could not save the counseling outcome. Please try again.',
      ),
    )

    onSave.mockRejectedValueOnce(
      new ApiError({
        type: 'urn:quiver:problem:bad-request',
        title: 'Bad request',
        status: 400,
        detail: 'Server validation rejected payload',
      }),
    )
    fireEvent.click(screen.getByTestId('outcome-save-button'))
    await waitFor(() =>
      expect(screen.getByTestId('outcome-submit-error')).toHaveTextContent(
        'Server validation rejected payload',
      ),
    )

    // Saving state disables button and shows 'Saving…'; medicalClearanceReceived marker & prior-hold null-date fallback render.
    rerender(
      <ResultsStepPanel
        patientSlug=""
        visitSlug=""
        workspace={makeWorkspace({
          activePriorReferralHold: {
            visitSlug: PRIOR_VISIT_SLUG,
            visitDate: null,
            source: 'results_referral',
          },
          sections: {
            ...makeWorkspace().sections,
            resultsOutcome: {
              data: {
                schemaVersion: 1,
                outcome: 'proceedsToRecommendation',
                reasonCode: null,
                summaryNote: null,
                medicalClearanceReceived: true,
                referralRemovedReason: null,
              },
              version: 5,
            },
          },
        })}
        sectionKey="resultsOutcome"
        saving={true}
        onSaveSection={onSave}
      />,
    )
    expect(screen.getByTestId('outcome-save-button')).toHaveTextContent('Saving…')
    expect(screen.getByTestId('medical-clearance-marker')).toHaveTextContent(
      'Medical clearance received',
    )
    expect(screen.getByTestId('prior-referral-clearance-checkbox')).toHaveTextContent(
      'Medical clearance received',
    )
    fireEvent.click(screen.getByTestId('refresh-unaided-results'))
  })

  it('Flo d7c73488: starts unsaved form with no outcome and no reason, clears reason on outcome change, and blocks save without both', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    render(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace()}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={onSave}
      />,
    )

    const outcomeSelect = screen.getByTestId('outcome-select') as HTMLSelectElement
    const saveButton = screen.getByTestId('outcome-save-button') as HTMLButtonElement
    const form = screen.getByTestId('counseling-outcome-form')

    // 1) New form starts with no outcome and no reason selected; cannot save.
    expect(outcomeSelect.value).toBe('')
    expect(screen.queryByTestId('outcome-reason-select')).not.toBeInTheDocument()
    expect(saveButton).toBeDisabled()
    fireEvent.submit(form)
    expect(onSave).not.toHaveBeenCalled()

    // 2) Choosing an outcome with a closed reason list leaves reason unselected; still cannot save.
    fireEvent.change(outcomeSelect, { target: { value: 'deferred' } })
    const reasonSelect = screen.getByTestId('outcome-reason-select') as HTMLSelectElement
    expect(reasonSelect.value).toBe('')
    expect(saveButton).toBeDisabled()
    fireEvent.submit(form)
    expect(onSave).not.toHaveBeenCalled()

    // 3) Selecting a reason from Deferred's closed list enables save.
    fireEvent.change(reasonSelect, { target: { value: 'wants_to_include_family' } })
    expect(reasonSelect.value).toBe('wants_to_include_family')
    expect(saveButton).not.toBeDisabled()

    // 4) Changing the outcome clears the prior reason and blocks save until a reason from the new outcome's closed list is picked.
    fireEvent.change(outcomeSelect, { target: { value: 'declined' } })
    expect((screen.getByTestId('outcome-reason-select') as HTMLSelectElement).value).toBe('')
    expect(saveButton).toBeDisabled()
    fireEvent.submit(form)
    expect(onSave).not.toHaveBeenCalled()

    // 5) Selecting a reason from Declined's closed list allows saving both.
    fireEvent.change(screen.getByTestId('outcome-reason-select'), {
      target: { value: 'cost' },
    })
    expect(saveButton).not.toBeDisabled()
    fireEvent.click(saveButton)

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        schemaVersion: 1,
        outcome: 'declined',
        reasonCode: 'cost',
        summaryNote: null,
        medicalClearanceReceived: false,
        referralRemovedReason: null,
      }),
    )
  })

  it('QVR-222 X4 & capabilities fail-closed: disables clearance when capability is false/missing and hides checkbox when intake already cleared prior hold', () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const { rerender } = render(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace({
          capabilities: undefined,
          activePriorReferralHold: {
            visitSlug: PRIOR_VISIT_SLUG,
            visitDate: '2026-10-15',
            source: 'results_referral',
          },
        })}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={onSave}
      />,
    )
    const expectedLabel = `Medical clearance received for the referral on ${formatDate('2026-10-15')}`
    expect(screen.getByLabelText(expectedLabel)).toBeDisabled()

    rerender(
      <ResultsStepPanel
        patientSlug={PATIENT_SLUG}
        visitSlug={VISIT_SLUG}
        workspace={makeWorkspace({
          capabilities: {
            canRecordReferralHold: true,
            canEditReferralHold: true,
            canMarkIntakeReviewed: true,
            canClearReferralHold: true,
            canRemoveReferralInError: true,
          },
          activePriorReferralHold: {
            visitSlug: PRIOR_VISIT_SLUG,
            visitDate: '2026-10-15',
            source: 'results_referral',
          },
          sections: {
            ...makeWorkspace().sections,
            intakeReview: {
              data: {
                schemaVersion: 1,
                hold: {
                  kind: 'cleared',
                  clearedAt: '2026-11-30T10:00:00.000Z',
                  clearedByDisplayName: 'Pat Example',
                  clearedActingAsDisplayName: null,
                  clearedSource: 'prior_visit_hold',
                  clearedPriorHoldVisitSlug: PRIOR_VISIT_SLUG,
                },
                review: null,
                history: [],
              },
              version: 1,
            },
          },
        })}
        sectionKey="resultsOutcome"
        saving={false}
        onSaveSection={onSave}
      />,
    )
    expect(screen.queryByTestId('prior-referral-clearance-checkbox')).not.toBeInTheDocument()
  })
})
