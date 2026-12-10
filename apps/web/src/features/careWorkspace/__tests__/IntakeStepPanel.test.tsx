import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  CareVisitWorkspaceResponse,
  ImportedIntakeSnapshotDto,
  IntakeReviewWireSection,
  PatientIntakeForVisitResponse,
} from '@quiver/types'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { formatDate } from '@/lib/format'
import { IntakeStepPanel } from '../IntakeStepPanel'

const PATIENT_SLUG = 'a'.repeat(24)
const VISIT_SLUG = 'b'.repeat(24)
const PRIOR_VISIT_SLUG = 'c'.repeat(24)
const SNAPSHOT_SLUG = 's'.repeat(24)

let visitIntakeQueryState: {
  data: PatientIntakeForVisitResponse | undefined
  isLoading: boolean
  isError: boolean
  refetch: ReturnType<typeof vi.fn>
}

const mockUsePatientIntake = vi.fn()

vi.mock('@/hooks/usePatientIntake', () => ({
  usePatientVisitIntake: () => visitIntakeQueryState,
  usePatientIntake: (...args: unknown[]) => mockUsePatientIntake(...args),
}))

function makeSnapshot(
  overrides: Partial<ImportedIntakeSnapshotDto> = {},
): ImportedIntakeSnapshotDto {
  return {
    snapshotSlug: SNAPSHOT_SLUG,
    patientSlug: PATIENT_SLUG,
    visitSlug: VISIT_SLUG,
    snapshotVersion: 2,
    source: 'suno',
    sourceFormId: 'syn_form_222',
    submittedAt: '2026-12-01T15:00:00.000Z',
    importedAt: '2026-12-01T15:05:00.000Z',
    definitionSlug: 'arrow_patient_intake',
    definitionVersion: 1,
    mappingVersion: '1',
    header: {
      submittedName: 'Pat Example',
      submittedEmail: 'pat@example.test',
    },
    answers: {
      full_name: 'Pat Example',
      email: 'pat-intake@example.test',
      hearing_asymmetry: true,
      hearing_onset_pattern: 'sudden',
      ear_infections: 'no',
      ear_surgery: 'maybe_later',
      ear_trauma_shape: false,
      dizziness_imbalance_falls: false,
    },
    sectionVerification: {
      '1': 'verified',
      '2': 'verified',
      '3': 'verified',
      '4': 'verified',
    },
    conceptVerification: {
      hearing_asymmetry: 'verified',
      hearing_onset_pattern: 'verified',
      ear_infections: 'verified',
      ear_surgery: 'verified',
      ear_trauma_shape: 'verified',
      dizziness_imbalance_falls: 'unverified',
    },
    discrepancies: [{ conceptKey: 'email', flag: 'differs_from_cdr' }],
    completeness: {
      status: 'incomplete',
      missingRequired: [{ key: 'primary_care_provider', label: 'Primary care provider' }],
    },
    dssi11: { status: 'withheld', reason: 'unverified_mapping' },
    importedConsents: [
      {
        consentKey: 'npp_receipt',
        status: 'agreed',
        effectiveDecision: 'agreed',
        optedOutByDefault: false,
        signerName: 'Pat Example',
        proxyRelationship: null,
        signedDate: '2026-12-01',
        source: 'suno',
        sourceFormId: 'syn_form_222',
        wordingText: 'HIPAA notice',
      },
    ],
    unmappedAnswers: [],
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
    visitDate: '2026-12-01',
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

function renderPanel(
  opts: {
    workspace?: CareVisitWorkspaceResponse
    saving?: boolean
    onSaveSection?: (payload: unknown) => Promise<void>
  } = {},
) {
  const onSaveSection = opts.onSaveSection ?? vi.fn().mockResolvedValue(undefined)
  return {
    onSaveSection,
    ...render(
      <MemoryRouter>
        <IntakeStepPanel
          patientSlug={PATIENT_SLUG}
          visitSlug={VISIT_SLUG}
          workspace={opts.workspace ?? makeWorkspace()}
          sectionKey="intakeReview"
          saving={opts.saving ?? false}
          onSaveSection={onSaveSection}
        />
      </MemoryRouter>,
    ),
  }
}

describe('IntakeStepPanel (QVR-222 AC 1–26)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    visitIntakeQueryState = {
      data: {
        status: 'connected',
        assignmentActive: true,
        snapshot: makeSnapshot(),
        discrepanciesChecked: true,
        latestSubmittedAt: '2026-12-01T15:00:00.000Z',
        discrepancyRecordValues: { email: 'pat-suno@example.test' },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }
  })

  it('AC 1, AC 2, AC 3, AC 4, AC 5, AC 11, AC 12, AC 21 & Flo E: renders header without DSSI-11, red flags + Not available, read-only differences, missing required consent warning, and deep link', () => {
    renderPanel()

    // Uses visit intake read ONLY, never chart intake read (AC 3)
    expect(mockUsePatientIntake).not.toHaveBeenCalled()

    // Header (AC 1) & NO DSSI-11 screener surface (AC 12)
    expect(screen.getByText('Updated in Suno')).toBeInTheDocument()
    expect(screen.getByText(/Incomplete: missing Primary care provider/)).toBeInTheDocument()
    expect(screen.queryByText(/DSSI-11/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/screener/i)).not.toBeInTheDocument()

    // Deep link to full chart intake with ?intake=<slug>#patient-intake (AC 3, Bob #9)
    const link = screen.getByTestId('intake-open-full-form-link')
    expect(link).toHaveAttribute(
      'href',
      `/clinical-review/${PATIENT_SLUG}?intake=${SNAPSHOT_SLUG}#patient-intake`,
    )

    // Red-flag callout (AC 4, AC 21, Flo E): flagged items + Not available for unverified & unrecognized
    expect(screen.getByTestId('intake-red-flag-alert')).toHaveTextContent('Asymmetric hearing loss')
    expect(screen.getByTestId('intake-red-flag-alert')).toHaveTextContent('Sudden')
    expect(screen.getByTestId('intake-red-flag-unavailable')).toHaveTextContent('Not available')
    expect(screen.getByTestId('intake-red-flag-unavailable')).toHaveTextContent(/dizziness/i)
    expect(screen.getByTestId('intake-red-flag-unavailable')).toHaveTextContent(/surgery/i)
    // Red flags never auto-create a hold (AC 21)
    expect(screen.getByTestId('intake-new-hold-form')).toBeInTheDocument()

    // Read-only demographic differences (AC 2, AC 11)
    const diffSection = screen.getByTestId('intake-demographic-differences')
    expect(diffSection).toHaveTextContent('pat-intake@example.test')
    expect(diffSection).toHaveTextContent('pat-suno@example.test')
    expect(diffSection).toHaveTextContent('Update demographics in Suno')

    // Consents block with shipped labels + missing required consent warning (AC 5)
    expect(screen.getByTestId('intake-missing-required-consent-warning')).toHaveTextContent(
      'Required consent not on file',
    )
    const consentsSection = screen.getByTestId('intake-consents')
    expect(consentsSection).toHaveTextContent('Not recorded in Suno')
    expect(consentsSection).toHaveTextContent('Not recorded: treated as opted out')
  })

  it('AC 1 & AC 2: shows Older intake banner and unchecked-differences note when newer snapshot exists', () => {
    visitIntakeQueryState.data = {
      status: 'connected',
      assignmentActive: true,
      snapshot: makeSnapshot({ submittedAt: '2026-11-10T15:00:00.000Z', discrepancies: [] }),
      discrepanciesChecked: false,
      latestSubmittedAt: '2026-12-05T15:00:00.000Z',
      discrepancyRecordValues: {},
    }
    renderPanel()
    expect(
      screen.getByText(`Older intake. Latest submitted ${formatDate('2026-12-05T15:00:00.000Z')}.`),
    ).toBeInTheDocument()
    expect(screen.getByTestId('intake-differences-unchecked')).toBeInTheDocument()
  })

  it('AC 6, AC 7, AC 8, AC 9, AC 14, AC 15 & BH222P-1/P-4: records hold with closed reasons, marks reviewed omitting history/stamps, enforces later-visit lock, and shows dual acting-as names in history', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const { rerender } = renderPanel({ onSaveSection: onSave })

    // Selecting "other_medical_concern" requires non-empty note
    fireEvent.change(screen.getByTestId('intake-hold-reason-select'), {
      target: { value: 'other_medical_concern' },
    })
    expect(screen.getByTestId('intake-save-hold-button')).toBeDisabled()
    fireEvent.change(screen.getByTestId('intake-hold-note'), {
      target: { value: 'Reported ear fullness' },
    })
    expect(screen.getByTestId('intake-hold-note-counter')).toHaveTextContent('21 / 1000')
    fireEvent.click(screen.getByTestId('intake-save-hold-button'))

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        schemaVersion: 1,
        hold: {
          kind: 'held',
          reasonCode: 'other_medical_concern',
          note: 'Reported ear fullness',
        },
        review: null,
      }),
    )

    // Mark intake reviewed sends markReviewed: true + snapshotSlug/version, NEVER history or timestamps
    onSave.mockClear()
    fireEvent.click(screen.getByTestId('mark-intake-reviewed-button'))
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        schemaVersion: 1,
        hold: { kind: 'none' },
        markReviewed: true,
        review: { snapshotSlug: SNAPSHOT_SLUG, snapshotVersion: 2 },
      }),
    )

    // Active hold + acting-as attribution + later-visit lock hides entered_in_error (AC 9, BH222P-1)
    const savedWire: IntakeReviewWireSection = {
      schemaVersion: 1,
      hold: {
        kind: 'held',
        reasonCode: 'ear_pain_drainage_or_infection',
        note: 'Red ear canal',
        recordedAt: '2026-12-01T16:00:00.000Z',
        recordedByDisplayName: 'Op Admin',
        recordedActingAsDisplayName: 'Dr Pat Example',
        updatedAt: '2026-12-01T16:00:00.000Z',
        updatedByDisplayName: 'Op Admin',
        updatedActingAsDisplayName: 'Dr Pat Example',
      },
      review: {
        snapshotSlug: SNAPSHOT_SLUG,
        snapshotVersion: 2,
        reviewedAt: '2026-12-01T16:05:00.000Z',
        reviewedByDisplayName: 'Op Admin',
        reviewedActingAsDisplayName: 'Dr Pat Example',
      },
      history: [
        {
          eventType: 'intake_reviewed',
          occurredAt: '2026-12-01T16:05:00.000Z',
          actorDisplayName: 'Op Admin',
          actingAsDisplayName: 'Dr Pat Example',
        },
      ],
    }
    rerender(
      <MemoryRouter>
        <IntakeStepPanel
          patientSlug={PATIENT_SLUG}
          visitSlug={VISIT_SLUG}
          workspace={makeWorkspace({
            hasLaterVisitTakenPlace: true,
            sections: {
              ...makeWorkspace().sections,
              intakeReview: { data: savedWire, version: 2 },
            },
          })}
          sectionKey="intakeReview"
          saving={false}
          onSaveSection={onSave}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('intake-reviewed-stamp')).toHaveTextContent(
      'Op Admin (acting as Dr Pat Example)',
    )
    expect(screen.getByTestId('intake-review-history')).toHaveTextContent(
      'Op Admin (acting as Dr Pat Example)',
    )
    fireEvent.click(screen.getByTestId('intake-toggle-removal-button'))
    expect(screen.getByText('Why is the referral being removed?')).toBeInTheDocument()
    expect(screen.queryByLabelText('Referral entered in error')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Medical clearance received')).toBeInTheDocument()
  })

  it('AC 10, AC 16, AC 20, AC 23 & X4: handles loading/error/no-snapshot, T10 unreadable notice, capabilities fail-closed, and X4 prior-hold deduplication', () => {
    // Loading state
    visitIntakeQueryState = { data: undefined, isLoading: true, isError: false, refetch: vi.fn() }
    const { rerender } = renderPanel()
    expect(screen.getByTestId('intake-step-loading')).toBeInTheDocument()

    // Connected with no snapshot -> staff can STILL record a hold or mark reviewed
    visitIntakeQueryState = {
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
    }
    rerender(
      <MemoryRouter>
        <IntakeStepPanel
          patientSlug={PATIENT_SLUG}
          visitSlug={VISIT_SLUG}
          workspace={makeWorkspace({
            capabilities: undefined,
            activePriorReferralHold: {
              visitSlug: PRIOR_VISIT_SLUG,
              visitDate: '2026-10-15',
              source: 'intake_hold',
            },
          })}
          sectionKey="intakeReview"
          saving={false}
          onSaveSection={vi.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('intake-no-snapshot')).toBeInTheDocument()
    expect(screen.getByTestId('intake-clear-prior-hold-button')).toBeDisabled()

    // X4: resultsOutcome already cleared prior hold -> hide clear-prior button on Intake
    rerender(
      <MemoryRouter>
        <IntakeStepPanel
          patientSlug={PATIENT_SLUG}
          visitSlug={VISIT_SLUG}
          workspace={makeWorkspace({
            activePriorReferralHold: {
              visitSlug: PRIOR_VISIT_SLUG,
              visitDate: '2026-10-15',
              source: 'intake_hold',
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
                version: 1,
              },
            },
          })}
          sectionKey="intakeReview"
          saving={false}
          onSaveSection={vi.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    )
    expect(screen.queryByTestId('intake-prior-hold-banner')).not.toBeInTheDocument()

    // T10 unreadable section disables intakeReview writes
    rerender(
      <MemoryRouter>
        <IntakeStepPanel
          patientSlug={PATIENT_SLUG}
          visitSlug={VISIT_SLUG}
          workspace={makeWorkspace({
            sections: {
              ...makeWorkspace().sections,
              intakeReview: { data: null, version: 3, unreadable: true },
            },
          })}
          sectionKey="intakeReview"
          saving={false}
          onSaveSection={vi.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('intake-review-unreadable-notice')).toBeInTheDocument()
    expect(screen.queryByTestId('intake-hold-panel')).not.toBeInTheDocument()
  })

  it('AC 13 & AC 26 static source checks: zero audiometric thresholds in intake red-flag sources and single copy of QVR-224 shared controls/vocabulary', () => {
    const careDir = join(__dirname, '..')
    const redFlagUi = readFileSync(join(careDir, 'IntakeRedFlagCallout.tsx'), 'utf8')
    const intakePanelUi = readFileSync(join(careDir, 'IntakeStepPanel.tsx'), 'utf8')
    const redFlagTypes = readFileSync(
      join(
        __dirname,
        '..',
        '..',
        '..',
        '..',
        '..',
        '..',
        'packages',
        'types',
        'src',
        'intake',
        'redFlags.ts',
      ),
      'utf8',
    )
    for (const src of [redFlagUi, intakePanelUi, redFlagTypes]) {
      expect(src).not.toMatch(/\b(15|20|25|30)\s*dB\b/i)
      expect(src).not.toMatch(/unilateral_tinnitus/i)
    }

    // AC 26: single source of truth for referral removal prompt & prior-hold label across careWorkspace
    const filesToScan = [
      'ReferralHoldControls.tsx',
      'CounselingOutcomeForm.tsx',
      'IntakeHoldPanel.tsx',
      'IntakeStepPanel.tsx',
    ]
    const promptHits = filesToScan.filter((f) =>
      readFileSync(join(careDir, f), 'utf8').includes('Why is the referral being removed?'),
    )
    expect(promptHits).toEqual(['ReferralHoldControls.tsx'])

    const priorLabelHits = filesToScan.filter((f) =>
      readFileSync(join(careDir, f), 'utf8').includes(
        'Medical clearance received for the referral on',
      ),
    )
    expect(priorLabelHits).toEqual(['ReferralHoldControls.tsx'])
  })
})
