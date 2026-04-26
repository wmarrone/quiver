import { OrgForm } from '@/components/admin/orgs/OrgForm'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

let posted: unknown = null

const server = setupServer(
  http.post(`${testApiBase}/api/orgs`, async ({ request }) => {
    posted = await request.json()
    return HttpResponse.json(
      {
        id: 9,
        slug: 'createdslug',
        name: (posted as { name: string }).name,
        type: (posted as { type: number }).type,
        isHipaaCe: false,
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
      { status: 201 },
    )
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  posted = null
})
afterAll(() => server.close())

describe('OrgForm', () => {
  it('shows validation for empty name', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgForm mode="create" onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => {
      expect(screen.getByText(/name is required/i)).toBeInTheDocument()
    })
  })

  it('submit calls orgs.create with body', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    renderWithProviders(<OrgForm mode="create" onSuccess={onSuccess} />)
    await user.type(screen.getByRole('textbox', { name: /^name$/i }), 'Gamma Practice')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(posted).toMatchObject({
      name: 'Gamma Practice',
      type: expect.any(Number) as number,
    })
  })
})
