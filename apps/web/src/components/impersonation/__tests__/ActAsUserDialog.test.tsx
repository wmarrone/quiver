import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ActAsUserDialog } from '@/components/impersonation/ActAsUserDialog'

const list = vi.fn()
const listImpersonationCandidates = vi.fn()
const startImpersonation = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    orgs: { list },
    me: { listImpersonationCandidates, startImpersonation },
  }),
}))

describe('ActAsUserDialog', () => {
  beforeEach(() => {
    list.mockReset()
    listImpersonationCandidates.mockReset()
    startImpersonation.mockReset()
    list.mockResolvedValue([{ id: 1, slug: 'acme', name: 'Acme' }])
    listImpersonationCandidates.mockResolvedValue({
      users: [
        {
          id: 9,
          email: 'jane@acme.com',
          firstName: 'Jane',
          lastName: 'Doe',
          isAdmin: false,
          isProvider: true,
        },
      ],
    })
    startImpersonation.mockResolvedValue(undefined)
    vi.stubGlobal('location', { ...window.location, assign: vi.fn() })
  })

  it('loads candidates for an org slug and starts impersonation', async () => {
    const user = userEvent.setup()
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <QueryClientProvider client={qc}>
        <ActAsUserDialog open onOpenChange={vi.fn()} initialOrgSlug="acme" />
      </QueryClientProvider>,
    )

    await waitFor(() => expect(listImpersonationCandidates).toHaveBeenCalled())
    expect(listImpersonationCandidates).toHaveBeenCalledWith({ orgSlug: 'acme' })
    expect(await screen.findByText('jane@acme.com')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Impersonate' }))
    await waitFor(() => expect(startImpersonation).toHaveBeenCalledWith(9))
  })
})
