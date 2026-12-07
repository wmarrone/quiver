import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OrgIntakeAssignmentPanel } from '@/components/admin/orgs/IntakeAssignment/OrgIntakeAssignmentPanel'

const mockGet = vi.fn()
const mockPropose = vi.fn()
const mockUpsert = vi.fn()
const mockDeactivate = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    intakeAssignments: {
      get: (...args: unknown[]) => mockGet(...args),
      propose: (...args: unknown[]) => mockPropose(...args),
      upsert: (...args: unknown[]) => mockUpsert(...args),
      deactivate: (...args: unknown[]) => mockDeactivate(...args),
    },
  }),
}))

function renderPanel(orgSlug = 'org-waterloo') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <OrgIntakeAssignmentPanel orgSlug={orgSlug} />
    </QueryClientProvider>,
  )
}

describe('OrgIntakeAssignmentPanel (QVR-221-AC5, BH221P-1, BH221R-5)', () => {
  beforeEach(() => {
    mockGet.mockReset()
    mockPropose.mockReset()
    mockUpsert.mockReset()
    mockDeactivate.mockReset()
  })

  it('rejects malformed sunoFormId before calling propose, and saves mappings pinned to arrow-patient-intake', async () => {
    mockGet.mockResolvedValue({
      status: 'not_connected',
      assignment: null,
      activeMapping: null,
      mappingVersions: [],
      recentDriftEvents: [],
    })
    mockPropose.mockResolvedValue({
      sunoFormId: 'form_3063',
      sunoFormTitle: 'Synthetic Intake',
      sourceSchemaFingerprint: 'a'.repeat(64),
      questions: [
        {
          questionId: 'q_1',
          label: 'Primary hearing concern',
          fieldType: 'text',
          required: true,
          options: [],
        },
      ],
      proposedHeaderRoles: {
        submittedNameQuestionIds: [],
        submittedEmailQuestionId: null,
        ignoredPracticeQuestionIds: [],
      },
      proposedConceptMappings: [
        {
          kind: 'single',
          conceptKey: 'hearing.primary_concern',
          sourceQuestionId: 'q_1',
          verificationState: 'verified',
          valueTransform: 'text',
        },
      ],
      proposedConsentMappings: [],
      proposedSectionVerification: {
        '1': 'verified',
        '2': 'verified',
        '3': 'verified',
        '4': 'verified',
      },
      proposedDssi11Mapping: null,
    })
    mockUpsert.mockResolvedValue({
      status: 'active',
      assignment: {
        slug: 'asg_1',
        sunoFormId: 'form_3063',
        sunoFormTitle: 'Synthetic Intake',
        activeMappingVersionNumber: 1,
        lastSyncedAt: null,
        lastDriftDetectedAt: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      activeMapping: null,
      mappingVersions: [],
      recentDriftEvents: [],
    })

    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByText('Not connected')).toBeInTheDocument()

    // BH221P-1: invalid formId rejected before API call
    const input = screen.getByLabelText('Suno form ID')
    await user.type(input, '../bad/id')
    await user.click(screen.getByRole('button', { name: 'Fetch schema & propose' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Suno form ID may contain only letters, digits, underscores, and hyphens',
    )
    expect(mockPropose).not.toHaveBeenCalled()

    // Valid formId proposes and saves pinned to 'arrow-patient-intake'
    await user.clear(input)
    await user.type(input, 'form_3063')
    await user.click(screen.getByRole('button', { name: 'Fetch schema & propose' }))

    expect(await screen.findByText(/Proposed mapping — Suno form form_3063/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save mapping version' }))

    await waitFor(() => expect(mockUpsert).toHaveBeenCalledTimes(1))
    expect(mockUpsert).toHaveBeenCalledWith(
      'org-waterloo',
      expect.objectContaining({
        sunoFormId: 'form_3063',
        definitionSlug: 'arrow-patient-intake',
        definitionVersion: 1,
      }),
    )
  })

  it('displays drifted status with schema counts and question IDs only and supports soft deactivation', async () => {
    mockGet.mockResolvedValue({
      status: 'drifted',
      assignment: {
        slug: 'asg_1',
        sunoFormId: 'form_3063',
        sunoFormTitle: 'Synthetic Intake',
        activeMappingVersionNumber: 2,
        lastSyncedAt: '2026-12-01T09:00:00.000Z',
        lastDriftDetectedAt: '2026-12-01T09:00:00.000Z',
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-12-01T09:00:00.000Z',
      },
      activeMapping: null,
      mappingVersions: [
        {
          slug: 'mv_2',
          versionNumber: 2,
          definitionSlug: 'arrow-patient-intake',
          definitionVersion: 1,
          sourceSchemaFingerprint: 'b'.repeat(64),
          headerRoles: {
            submittedNameQuestionIds: [],
            submittedEmailQuestionId: null,
            ignoredPracticeQuestionIds: [],
          },
          conceptMappings: [],
          consentMappings: [],
          sectionVerification: {
            '1': 'verified',
            '2': 'verified',
            '3': 'verified',
            '4': 'verified',
          },
          dssi11Mapping: null,
          createdAt: '2026-11-15T00:00:00.000Z',
        },
      ],
      recentDriftEvents: [
        {
          slug: 'drift_1',
          mappingVersionNumber: 2,
          submissionsCheckedCount: 10,
          driftedSubmissionsCount: 3,
          unknownQuestionIds: ['q_unknown_99'],
          missingQuestionIds: ['q_missing_12'],
          changedOptionQuestionIds: [],
          detectedAt: '2026-12-01T09:00:00.000Z',
        },
      ],
    })
    mockDeactivate.mockResolvedValue(undefined)

    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByText('Drifted')).toBeInTheDocument()
    expect(screen.getByText(/3\/10 submissions drifted/)).toBeInTheDocument()
    expect(screen.getByText(/q_unknown_99/)).toBeInTheDocument()
    expect(screen.getByText(/q_missing_12/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Deactivate assignment' }))
    await waitFor(() => expect(mockDeactivate).toHaveBeenCalledWith('org-waterloo'))
  })
})
