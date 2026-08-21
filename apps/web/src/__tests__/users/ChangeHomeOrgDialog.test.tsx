import { ChangeHomeOrgDialog } from '@/components/users/ChangeHomeOrgDialog'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const putBodies: { orgSlug: string }[] = []

const server = setupServer(
  http.get(`${testApiBase}/api/users/invite-eligible-orgs`, () =>
    HttpResponse.json({
      orgs: [
        {
          orgId: 1,
          orgSlug: 'platform',
          orgName: 'Platform',
          isOwner: false,
          isPrimaryForJit: false,
        },
        {
          orgId: 2,
          orgSlug: 'sibling',
          orgName: 'Sibling',
          isOwner: false,
          isPrimaryForJit: false,
        },
        {
          orgId: 3,
          orgSlug: 'jit-home',
          orgName: 'JIT Home',
          isOwner: true,
          isPrimaryForJit: true,
        },
      ],
    }),
  ),
  http.put(`${testApiBase}/api/users/usr/home-org`, async ({ request }) => {
    putBodies.push((await request.json()) as { orgSlug: string })
    return HttpResponse.json({ slug: 'usr', orgId: 3 })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  putBodies.length = 0
})
afterAll(() => server.close())

function renderDialog(
  onMoved: (args: {
    fromOrgSlug: string | undefined
    toOrgSlug: string
    removePrevious: boolean
  }) => void,
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/admin/orgs/platform/users/usr']}>
          <Routes>
            <Route
              path="/admin/orgs/:slug/users/:userSlug"
              element={
                <ChangeHomeOrgDialog
                  userSlug="usr"
                  userEmail="pat@acme.example"
                  currentHomeOrgSlug="platform"
                  open
                  onOpenChange={() => {}}
                  onMoved={onMoved}
                />
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('ChangeHomeOrgDialog', () => {
  it('defaults to the Primary JIT org and reports the move for cleanup', async () => {
    const user = userEvent.setup()
    const onMoved = vi.fn()
    renderDialog(onMoved)

    expect(await screen.findByRole('combobox')).toHaveTextContent(/JIT Home \(Primary JIT\)/i)
    await user.click(screen.getByRole('button', { name: /^change home organization$/i }))

    await waitFor(() => expect(putBodies).toHaveLength(1))
    expect(putBodies[0]?.orgSlug).toBe('jit-home')
    expect(onMoved).toHaveBeenCalledWith({
      fromOrgSlug: 'platform',
      toOrgSlug: 'jit-home',
      removePrevious: true,
    })
  })

  it('omits the current home org from the choices', async () => {
    const user = userEvent.setup()
    renderDialog(vi.fn())

    await user.click(await screen.findByRole('combobox'))

    expect(await screen.findByRole('option', { name: /sibling/i })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /^platform$/i })).not.toBeInTheDocument()
  })

  it('keeps the previous membership when the operator unchecks removal', async () => {
    const user = userEvent.setup()
    const onMoved = vi.fn()
    renderDialog(onMoved)

    await user.click(await screen.findByRole('checkbox', { name: /remove previous membership/i }))
    await user.click(screen.getByRole('button', { name: /^change home organization$/i }))

    await waitFor(() => expect(onMoved).toHaveBeenCalled())
    expect(onMoved.mock.calls[0]?.[0]).toMatchObject({ removePrevious: false })
  })
})
