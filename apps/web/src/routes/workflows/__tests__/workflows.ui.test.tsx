import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import WorkflowsAssignmentsRoute from '@/routes/workflows/index'
import WorkflowAssignmentDetailRoute from '@/routes/workflows/[slug]'

const createAssignment = vi.fn()
const listAssignments = vi.fn()
const listDefinitions = vi.fn()
const getAssignment = vi.fn()
const revokeGrant = vi.fn()
const patchAssignment = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    workflows: {
      createAssignment,
      listAssignments,
      listDefinitions,
      getAssignment,
      revokeGrant,
      patchAssignment,
      issueGrant: vi.fn(),
      remind: vi.fn(),
      completeAssignment: vi.fn(),
      kioskGrant: vi.fn(),
      addAssignmentItem: vi.fn(),
      removeAssignmentItem: vi.fn(),
    },
  }),
}))

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}))

function wrap(ui: ReactElement, path = '/workflows') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/workflows" element={ui} />
          <Route path="/workflows/:slug" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('workflows UI', () => {
  beforeEach(() => {
    createAssignment.mockReset()
    listAssignments.mockReset()
    listDefinitions.mockReset()
    getAssignment.mockReset()
    revokeGrant.mockReset()
    patchAssignment.mockReset()
    listAssignments.mockResolvedValue({ assignments: [] })
    listDefinitions.mockResolvedValue({
      definitions: [{ slug: 'intake-v1', version: 1, title: 'Intake', isPhi: true }],
    })
    createAssignment.mockResolvedValue({ slug: 'asg-1' })
    revokeGrant.mockResolvedValue(undefined)
    patchAssignment.mockResolvedValue({})
  })

  it('creates an assignment with selected definition and verification policy', async () => {
    const user = userEvent.setup()
    wrap(<WorkflowsAssignmentsRoute />)

    await user.type(screen.getByLabelText('Recipient name'), 'Jane Doe')
    await user.selectOptions(screen.getByLabelText('Questionnaire definition'), 'intake-v1')
    await user.selectOptions(screen.getByLabelText('Verification policy'), 'knowledge_and_otp')
    await user.click(screen.getByRole('button', { name: 'Create draft assignment' }))

    await waitFor(() => expect(createAssignment).toHaveBeenCalled())
    expect(createAssignment).toHaveBeenCalledWith({
      recipientName: 'Jane Doe',
      recipientEmail: null,
      verificationPolicy: 'knowledge_and_otp',
      items: [{ definitionSlug: 'intake-v1' }],
    })
  })

  it('revokes an active grant from the detail page', async () => {
    const user = userEvent.setup()
    getAssignment.mockResolvedValue({
      slug: 'asg-1',
      recipientName: 'Jane',
      recipientEmail: 'j@x.com',
      recipientPhone: null,
      subjectPatientId: null,
      deliveryApp: 'care',
      deliveryMethod: 'email',
      verificationPolicy: 'none',
      verificationRequired: false,
      status: 'issued',
      expiresAt: '2030-01-01T00:00:00.000Z',
      completedAt: null,
      createdInOrgId: 1,
      ownerOrgId: 1,
      items: [],
      grants: [
        {
          id: 42,
          grantType: 'magic_link',
          expiresAt: '2030-01-01T00:00:00.000Z',
          useCount: 0,
          maxUses: 50,
        },
      ],
    })

    wrap(<WorkflowAssignmentDetailRoute />, '/workflows/asg-1')
    expect(await screen.findByText(/#42/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Revoke' }))
    await waitFor(() => expect(revokeGrant).toHaveBeenCalledWith('asg-1', 42))
  })

  it('patches draft recipient and deadline', async () => {
    const user = userEvent.setup()
    getAssignment.mockResolvedValue({
      slug: 'asg-1',
      recipientName: 'Jane',
      recipientEmail: 'j@x.com',
      recipientPhone: null,
      subjectPatientId: null,
      deliveryApp: 'care',
      deliveryMethod: 'email',
      verificationPolicy: 'none',
      verificationRequired: false,
      status: 'draft',
      expiresAt: '2030-01-01T12:00:00.000Z',
      completedAt: null,
      createdInOrgId: 1,
      ownerOrgId: 1,
      items: [],
      grants: [],
    })

    wrap(<WorkflowAssignmentDetailRoute />, '/workflows/asg-1')
    const nameInput = await screen.findByLabelText('Recipient name')
    await user.clear(nameInput)
    await user.type(nameInput, 'Jane Updated')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(patchAssignment).toHaveBeenCalled())
    expect(patchAssignment).toHaveBeenCalledWith(
      'asg-1',
      expect.objectContaining({
        recipientName: 'Jane Updated',
        recipientEmail: 'j@x.com',
      }),
    )
  })
})
