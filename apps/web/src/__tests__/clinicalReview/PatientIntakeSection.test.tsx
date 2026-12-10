import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  ARROW_PATIENT_INTAKE_SLUG,
  intakeTemplateRegistryKey,
  questionnaireSchema,
  type ImportedIntakeSnapshotDto,
  type IntakeRenderTemplateRegistry,
  type PatientIntakeChartResponse,
} from '@quiver/types'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PatientIntakeSection } from '@/components/clinicalReview/PatientIntake/PatientIntakeSection'
import { patientIntakeChartKey } from '@/lib/clinicalReview/patientIntakeQueryKeys'
import { resetAllQueries } from '@/lib/resetAppState'
import { formatDate } from '@/lib/format'
import type { PatientIntakeChartReader } from '@/hooks/usePatientIntake'

const mockGetPatientIntake = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    cdr: {
      getPatientIntake: (...args: unknown[]) => mockGetPatientIntake(...args),
    },
  }),
}))

let mockXOrgContext: string | undefined = 'org-waterloo'

vi.mock('@/hooks/useOrgContext', () => ({
  useOrgContext: () => ({ xOrgContext: mockXOrgContext }),
}))

vi.mock('@/hooks/useActiveOrgSlug', () => ({
  useActiveOrgSlug: () => 'org-waterloo',
}))

vi.mock('@/hooks/useClinicalPhiQueryEnabled', () => ({
  useClinicalPhiQueryEnabled: () => true,
  useClinicalPracticeKey: () => 'practice-waterloo',
}))

/**
 * Synthetic test-only render template matching the concept-key grammar for
 * Sections I–IV (contains zero published clinical reference text or DSSI-11
 * instrument copy — FLO45P-6).
 */
const TEST_INTAKE_TEMPLATE = questionnaireSchema.parse({
  schemaVersion: 1,
  sections: [
    { id: 'sec_1', title: 'Section I — About You', order: 1 },
    { id: 'sec_2', title: 'Section II — Your Hearing', order: 2 },
    { id: 'sec_3', title: 'Section III — Health & Daily Life', order: 3 },
    { id: 'sec_4', title: 'Section IV — Medical Background', order: 4 },
  ],
  scaleDefinitions: [
    {
      id: 'synthetic_scale',
      min: 0,
      max: 4,
      step: 1,
      pointLabels: {
        '0': 'None',
        '1': 'Minimal',
        '2': 'Mild',
        '3': 'Notable',
        '4': 'Moderate',
      },
    },
  ],
  questions: [
    {
      id: 'full_name',
      sectionId: 'sec_1',
      order: 1,
      type: 'free_text',
      prompt: 'Full name',
      required: false,
    },
    {
      id: 'primary_phone',
      sectionId: 'sec_1',
      order: 2,
      type: 'free_text',
      prompt: 'Primary phone',
      required: false,
    },
    {
      id: 'reason_for_visit',
      sectionId: 'sec_1',
      order: 3,
      type: 'free_text',
      prompt: 'Reason for visit',
      required: false,
    },
    {
      id: 'hearing_difficulty_laterality',
      sectionId: 'sec_2',
      order: 1,
      type: 'free_text',
      prompt: 'Hearing difficulty',
      required: false,
    },
    {
      id: 'wellness_concerns',
      sectionId: 'sec_3',
      order: 1,
      type: 'scale_grid',
      prompt: 'Wellness concerns',
      required: false,
      rows: [
        {
          id: 'memory_1',
          prompt: 'Memory concern (synthetic)',
          scaleDefinitionId: 'synthetic_scale',
        },
        {
          id: 'tinnitus_bother',
          prompt: 'Tinnitus bother (synthetic)',
          scaleDefinitionId: 'synthetic_scale',
        },
      ],
    },
    {
      id: 'medical_history',
      sectionId: 'sec_4',
      order: 1,
      type: 'row_grid',
      prompt: 'Medical history',
      required: false,
      rows: [{ id: 'diabetes', prompt: 'Diabetes' }],
      columns: [
        {
          id: 'has_condition',
          type: 'single_select',
          prompt: 'History',
          required: false,
          options: [
            { code: 'yes', label: 'Yes' },
            { code: 'no', label: 'No' },
          ],
        },
        {
          id: 'details',
          type: 'free_text',
          prompt: 'Details',
          required: false,
        },
      ],
    },
  ],
})

const TEST_TEMPLATES: IntakeRenderTemplateRegistry = {
  [intakeTemplateRegistryKey(ARROW_PATIENT_INTAKE_SLUG, 1)]: TEST_INTAKE_TEMPLATE,
}

const XSS_MARKUP = '<script>window.__xss=1</script><img src=x onerror=alert(1)>'

function buildGoldenSnapshot(
  overrides: Partial<ImportedIntakeSnapshotDto> = {},
): ImportedIntakeSnapshotDto {
  return {
    snapshotSlug: 'snap_latest_01',
    patientSlug: 'pat_synthetic_01',
    source: 'suno',
    sourceFormId: '3063',
    definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
    definitionVersion: 1,
    mappingVersion: 'v1',
    submittedAt: '2026-11-15T14:30:00.000Z',
    importedAt: '2026-11-28T09:15:00.000Z',
    header: {
      submittedName: 'Jane Synthetic',
      submittedEmail: 'jane@example.test',
    },
    answers: {
      full_name: 'Jane Synthetic',
      reason_for_visit: `Trouble hearing ${XSS_MARKUP}`,
      hearing_difficulty_laterality: 'Both ears',
      'wellness_concerns.tinnitus_bother': 4,
      'medical_history.diabetes.has_condition': 'no',
    },
    sectionVerification: {
      '1': 'verified',
      '2': 'verified',
      '3': 'verified',
      '4': 'verified',
    },
    conceptVerification: {
      'wellness_concerns.memory_1': 'unverified',
      'medical_history.diabetes.details': 'unverified',
    },
    completeness: {
      status: 'incomplete',
      missingRequired: [{ conceptKey: 'primary_phone', label: 'Primary phone' }],
    },
    discrepancies: [
      {
        conceptKey: 'full_name',
        flag: 'differs_from_cdr',
      },
      {
        conceptKey: 'reason_for_visit',
        flag: 'missing_in_cdr',
      },
      {
        conceptKey: 'primary_phone',
        flag: 'missing_in_intake',
      },
    ],
    dssi11: {
      status: 'withheld',
      reason: 'wording_mismatch',
      mismatches: ['item_1'],
      flaggedForClinicalReview: true,
      provenance: {
        kind: 'module',
        moduleName: 'dssi11_v1',
        moduleVersion: '1.0.0',
      },
    },
    importedConsents: [
      {
        consentKey: 'npp_receipt',
        status: 'agreed',
        effectiveDecision: 'agreed',
        optedOutByDefault: false,
        signerName: 'Jane Synthetic',
        proxyRelationship: null,
        signedDate: '2026-11-15',
        source: 'suno',
        sourceFormId: '3063',
        wordingText: `HIPAA receipt text ${XSS_MARKUP}`,
      },
      {
        consentKey: 'evaluation_treatment',
        status: 'unknown',
        effectiveDecision: null,
        optedOutByDefault: false,
        signerName: null,
        proxyRelationship: null,
        signedDate: null,
        source: 'suno',
        sourceFormId: '3063',
        wordingText: 'Treatment evaluation wording',
      },
      {
        consentKey: 'marketing_communication',
        status: 'unknown',
        effectiveDecision: 'declined',
        optedOutByDefault: true,
        signerName: null,
        proxyRelationship: null,
        signedDate: null,
        source: 'suno',
        sourceFormId: '3063',
        wordingText: 'Marketing preference wording',
      },
      {
        consentKey: 'photo_video_release',
        status: 'declined',
        effectiveDecision: 'declined',
        optedOutByDefault: false,
        signerName: 'Jane Synthetic',
        proxyRelationship: 'Self',
        signedDate: '2026-11-15',
        source: 'suno',
        sourceFormId: '3063',
        wordingText: 'Photo release wording',
      },
    ],
    unmappedAnswers: [
      {
        sourceKey: 'q_extra_99',
        sourceLabel: `Referral detail ${XSS_MARKUP}`,
        rawValue: `Heard from neighbor ${XSS_MARKUP}`,
      },
    ],
    ...overrides,
  }
}

function renderSection(reader: PatientIntakeChartReader, templates = TEST_TEMPLATES) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const result = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <PatientIntakeSection
          patientSlug="pat_synthetic_01"
          enabled
          reader={reader}
          templates={templates}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { ...result, qc }
}

describe('PatientIntakeSection (QVR-45-AC3, BH4, AC5, AC6, FLO45P-1..5, Bob R1 #2 & R2 L1)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockXOrgContext = 'org-waterloo'
  })

  it('QVR-45-AC3, BH4, AC5, FLO45P-1..4: renders golden 5-section snapshot safely with exact clinical copy', async () => {
    const golden = buildGoldenSnapshot()
    const reader: PatientIntakeChartReader = vi.fn().mockResolvedValue({
      status: 'connected',
      snapshots: [golden],
    } satisfies PatientIntakeChartResponse)

    const { container } = renderSection(reader)

    // FLO45P-1: header uses submittedAt (NOT importedAt), and single snapshot hides picker
    expect(await screen.findByText(`As of ${formatDate(golden.submittedAt)}`)).toBeInTheDocument()
    expect(screen.queryByLabelText('Intake submission')).not.toBeInTheDocument()
    expect(screen.getByText(/Imported .*Source: Suno form 3063/)).toBeInTheDocument()

    // FLO45P-2 & FLO45-4: missing required concept shown in banner AND as "Not answered" in row,
    // while unverified concepts show "Not available"
    expect(screen.getByText('Incomplete: missing Primary phone')).toBeInTheDocument()
    expect(screen.getByText('Not answered')).toBeInTheDocument()
    expect(screen.getAllByText('Not available')).toHaveLength(2)

    // FLO45C-2: discrepancy badges shown without mutating CDR
    expect(screen.getByText('Differs from chart')).toBeInTheDocument()
    expect(screen.getByText('Not on chart')).toBeInTheDocument()
    expect(screen.getByText('Not on intake')).toBeInTheDocument()
    expect(screen.queryByText(/Suno CDR/)).not.toBeInTheDocument()

    // FLO45P-4: exact withheld copy with zero "SME" wording
    expect(
      screen.getByText(
        "DSSI-11 score withheld: this form's wording or answer options differ from the published DSSI-11. Answers are shown below and flagged for clinical review.",
      ),
    ).toBeInTheDocument()
    expect(container.textContent).not.toContain('SME')

    // Section V imported consents + FLO45P-3 unknown labels
    expect(screen.getByText('Section V — Consents')).toBeInTheDocument()
    expect(screen.getAllByText('Imported from Suno').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('Agreed')).toBeInTheDocument()
    expect(screen.getByText('Declined')).toBeInTheDocument()
    expect(screen.getByText('Not recorded in Suno')).toBeInTheDocument()
    expect(screen.getByText('Not recorded: treated as opted out')).toBeInTheDocument()

    // Collapsible unmapped answers
    expect(screen.getByText('Additional imported answers (1)')).toBeInTheDocument()

    // QVR-45-BH4: markup rendered strictly as plain text, zero injected DOM elements
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText(`Trouble hearing ${XSS_MARKUP}`)).toBeInTheDocument()
    expect(screen.getByText(`HIPAA receipt text ${XSS_MARKUP}`)).toBeInTheDocument()
    expect(screen.getByText(`Heard from neighbor ${XSS_MARKUP}`)).toBeInTheDocument()
  })

  it('QVR-45-BH4 static check: zero dangerouslySetInnerHTML in PatientIntake components', () => {
    const dir = path.resolve(__dirname, '../../components/clinicalReview/PatientIntake')
    const files = readdirSync(dir).filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))
    expect(files.length).toBeGreaterThanOrEqual(5)
    for (const file of files) {
      const src = readFileSync(path.join(dir, file), 'utf8')
      expect(src).not.toContain('dangerouslySetInnerHTML')
    }
  })

  it('FLO45P-1 & FLO45P-4: multi-snapshot picker shows latest label, older-intake banner, and DSSI unavailable copy', async () => {
    const user = userEvent.setup()
    const newer = buildGoldenSnapshot({
      snapshotSlug: 'snap_newer',
      submittedAt: '2026-11-20T12:00:00.000Z',
      dssi11: { status: 'unavailable', reason: 'not_present' },
    })
    const older = buildGoldenSnapshot({
      snapshotSlug: 'snap_older',
      submittedAt: '2026-10-05T12:00:00.000Z',
      answers: { full_name: 'Jane Older' },
    })

    const reader: PatientIntakeChartReader = vi.fn().mockResolvedValue({
      status: 'connected',
      snapshots: [newer, older],
    } satisfies PatientIntakeChartResponse)

    renderSection(reader)

    const picker = await screen.findByLabelText('Intake submission')
    const options = Array.from(picker.querySelectorAll('option')).map((o) => o.textContent)
    expect(options).toEqual([
      `Submitted ${formatDate(newer.submittedAt)} (latest)`,
      `Submitted ${formatDate(older.submittedAt)}`,
    ])
    expect(screen.getByText('DSSI-11 score not available.')).toBeInTheDocument()
    expect(screen.queryByText(/Older intake\./)).not.toBeInTheDocument()

    await user.selectOptions(picker, '1')
    expect(
      screen.getByText(`Older intake. Latest submitted ${formatDate(newer.submittedAt)}.`),
    ).toBeInTheDocument()
    expect(screen.getByText('Jane Older')).toBeInTheDocument()
  })

  it('QVR-45-VERSION-PIN (FLO45C-1 / Bob R1 #2): unknown template version displays plan §5.4 copy without internal slug', async () => {
    const v99 = buildGoldenSnapshot({ definitionVersion: 99 })
    const reader: PatientIntakeChartReader = vi.fn().mockResolvedValue({
      status: 'connected',
      snapshots: [v99],
    })

    renderSection(reader)
    const notice = await screen.findByText(
      'This intake uses template version v99, which this view does not yet support.',
    )
    expect(notice).toBeInTheDocument()
    expect(notice.textContent).not.toContain('arrow-patient-intake')
  })

  it('Bob R2 L1: one snapshot with malformed answer values shows its own inline error while other snapshots still render', async () => {
    const user = userEvent.setup()
    const malformed = buildGoldenSnapshot({
      snapshotSlug: 'snap_bad',
      submittedAt: '2026-11-25T12:00:00.000Z',
      answers: {
        // Invalid value shape (number for free_text) + unknown key
        full_name: 12345,
        unknown_concept_key: 'oops',
      },
    })
    const validOlder = buildGoldenSnapshot({
      snapshotSlug: 'snap_good',
      submittedAt: '2026-10-10T12:00:00.000Z',
      answers: {
        full_name: 'Jane Valid Snapshot',
      },
    })

    const reader: PatientIntakeChartReader = vi.fn().mockResolvedValue({
      status: 'connected',
      snapshots: [malformed, validOlder],
    })

    renderSection(reader)

    expect(
      await screen.findByText(
        'This intake snapshot contains invalid answer data and cannot be displayed.',
      ),
    ).toBeInTheDocument()

    // Picker stays usable and switching to the valid snapshot renders it cleanly
    const picker = screen.getByLabelText('Intake submission')
    await user.selectOptions(picker, '1')
    expect(await screen.findByText('Jane Valid Snapshot')).toBeInTheDocument()
  })

  it('QVR-45-AC6 & FLO45C-3: renders loading, not_connected, no_intake, and error state with working Retry button', async () => {
    const user = userEvent.setup()

    // 1. Not connected
    const notConn = renderSection(
      vi.fn().mockResolvedValue({ status: 'not_connected', snapshots: [] }),
    )
    expect(await screen.findByText('Intake not connected')).toBeInTheDocument()
    notConn.unmount()

    // 2. Connected with zero snapshots -> "No intake on file"
    const noIntake = renderSection(
      vi.fn().mockResolvedValue({ status: 'connected', snapshots: [] }),
    )
    expect(await screen.findByText('No intake on file')).toBeInTheDocument()
    noIntake.unmount()

    // 3. Loading state
    const loading = renderSection(() => new Promise(() => undefined))
    expect(screen.getByText('Loading patient intake…')).toBeInTheDocument()
    loading.unmount()

    // 4. Error state with Retry button that refetches and recovers (FLO45C-3)
    const retryReader = vi
      .fn<PatientIntakeChartReader>()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ status: 'connected', snapshots: [] })
    const errored = renderSection(retryReader)
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load patient intake.')
    const retryButton = screen.getByRole('button', { name: 'Retry' })
    await user.click(retryButton)
    expect(await screen.findByText('No intake on file')).toBeInTheDocument()
    expect(retryReader).toHaveBeenCalledTimes(2)
    errored.unmount()
  })

  it('clears cached patient intake queries on resetAllQueries (org switch / logout)', async () => {
    const qc = new QueryClient()
    const key = patientIntakeChartKey({
      orgSlug: 'org-a',
      xOrgContext: 'org-a',
      practiceKey: 'prac-a',
      patientSlug: 'pat_synthetic_01',
    })
    qc.setQueryData(key, { status: 'connected', snapshots: [] })
    expect(qc.getQueryData(key)).toBeDefined()

    await resetAllQueries(qc)
    await waitFor(() => expect(qc.getQueryData(key)).toBeUndefined())
  })

  it('covers default reader, disabled render, scored DSSI-11, section-level unverified, empty consents, and null unmapped labels', async () => {
    // Disabled section renders nothing
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const disabled = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <PatientIntakeSection patientSlug="pat_synthetic_01" enabled={false} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(disabled.container.textContent).toBe('')
    disabled.unmount()

    // Default QVR-221 reader delegates to client.cdr.getPatientIntake
    mockXOrgContext = undefined
    mockGetPatientIntake.mockResolvedValueOnce({ status: 'not_connected', snapshots: [] })
    const defaultRender = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <PatientIntakeSection patientSlug="pat_synthetic_01" enabled />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Intake not connected')).toBeInTheDocument()
    expect(mockGetPatientIntake).toHaveBeenCalledWith('pat_synthetic_01', undefined)
    defaultRender.unmount()

    // Scored DSSI-11, complete intake, null header, sectionVerification unverified, empty consents, null sourceLabel
    const scoredSnapshot = buildGoldenSnapshot({
      snapshotSlug: 'snap_scored',
      header: { submittedName: null, submittedEmail: null },
      completeness: { status: 'complete', missingRequired: [] },
      sectionVerification: {
        '1': 'verified',
        '2': 'unverified',
        '3': 'unverified',
        '4': 'unverified',
      },
      conceptVerification: {},
      dssi11: {
        status: 'scored',
        score: 21,
        band: 'Moderate',
        provenance: { kind: 'module', moduleName: 'dssi11_v1', moduleVersion: '1.0.0' },
      },
      importedConsents: [],
      unmappedAnswers: [{ sourceKey: 'q_unlabeled', sourceLabel: null, rawValue: 'plain value' }],
    })
    const withEmptySection = questionnaireSchema.parse({
      ...TEST_INTAKE_TEMPLATE,
      sections: [
        ...TEST_INTAKE_TEMPLATE.sections,
        { id: 'sec_empty', title: 'Empty Section', order: 5 },
      ],
    })
    const scored = renderSection(
      vi.fn().mockResolvedValue({ status: 'connected', snapshots: [scoredSnapshot] }),
      { [intakeTemplateRegistryKey(ARROW_PATIENT_INTAKE_SLUG, 1)]: withEmptySection },
    )
    expect(await screen.findByText('21')).toBeInTheDocument()
    expect(screen.getByText('(Moderate)')).toBeInTheDocument()
    expect(screen.getByText('No imported consent records.')).toBeInTheDocument()
    expect(screen.getByText('No questions in this section.')).toBeInTheDocument()
    expect(screen.getAllByText('q_unlabeled').length).toBeGreaterThanOrEqual(1)
    scored.unmount()

    // Empty unmapped answers omits the collapsible block; null consent wording renders em-dash
    const emptyUnmapped = buildGoldenSnapshot({
      snapshotSlug: 'snap_no_unmapped',
      unmappedAnswers: [],
      importedConsents: [
        {
          consentKey: 'npp_receipt',
          status: 'agreed',
          effectiveDecision: 'agreed',
          optedOutByDefault: false,
          signerName: null,
          proxyRelationship: null,
          signedDate: null,
          source: 'suno',
          sourceFormId: '3063',
          wordingText: null,
        },
      ],
    })
    const emptyUnmappedRender = renderSection(
      vi.fn().mockResolvedValue({ status: 'connected', snapshots: [emptyUnmapped] }),
    )
    await screen.findByText('Section V — Consents')
    expect(screen.queryByText(/Additional imported answers/)).not.toBeInTheDocument()
    emptyUnmappedRender.unmount()
  })

  it('QVR-221 FLO221P-2 / Bob L1: shows Updated in Suno badge only when snapshotVersion > 1', async () => {
    const revisedV2 = buildGoldenSnapshot({
      snapshotSlug: 'snap_v2',
      snapshotVersion: 2,
      submittedAt: '2026-11-28T15:00:00.000Z',
    })
    const initialV1 = buildGoldenSnapshot({
      snapshotSlug: 'snap_v1',
      snapshotVersion: 1,
      submittedAt: '2026-11-20T15:00:00.000Z',
    })

    renderSection(
      vi.fn().mockResolvedValue({
        status: 'connected',
        assignmentActive: true,
        snapshots: [revisedV2, initialV1],
      }),
    )

    expect(await screen.findByText('Updated in Suno')).toBeInTheDocument()
    const picker = screen.getByLabelText('Intake submission') as HTMLSelectElement
    expect(picker.options[0]?.textContent).toContain('Updated in Suno')
    expect(picker.options[1]?.textContent).not.toContain('Updated in Suno')

    const user = userEvent.setup()
    await user.selectOptions(picker, '1')
    expect(screen.queryByText('Updated in Suno')).not.toBeInTheDocument()
  })

  it('QVR-222 Bob #9: mounts #patient-intake anchor and pre-selects snapshot matching ?intake=<slug>', async () => {
    const newer = buildGoldenSnapshot({
      snapshotSlug: 'snap_newer_slug_01',
      submittedAt: '2026-12-05T15:00:00.000Z',
    })
    const older = buildGoldenSnapshot({
      snapshotSlug: 'snap_older_slug_02',
      submittedAt: '2026-11-15T15:00:00.000Z',
    })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const reader: PatientIntakeChartReader = vi.fn().mockResolvedValue({
      status: 'connected',
      assignmentActive: true,
      snapshots: [newer, older],
    })
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={[
            '/clinical-review/patients/pat_synthetic_01?intake=snap_older_slug_02#patient-intake',
          ]}
        >
          <PatientIntakeSection
            patientSlug="pat_synthetic_01"
            enabled
            reader={reader}
            templates={TEST_TEMPLATES}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(
      await screen.findByText(`As of ${formatDate('2026-11-15T15:00:00.000Z')}`),
    ).toBeInTheDocument()
    expect(container.querySelector('#patient-intake')).not.toBeNull()
    expect(screen.getByText(/Older intake\./)).toBeInTheDocument()
    const picker = screen.getByLabelText('Intake submission') as HTMLSelectElement
    expect(picker.value).toBe('1')
  })
})
