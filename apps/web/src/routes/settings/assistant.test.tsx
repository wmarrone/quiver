import AssistantSettingsRoute from '@/routes/settings/assistant'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.fn()
const disconnect = vi.fn()
const logout = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    assistantGrant: { get, disconnect },
    auth: { logout },
  }),
}))

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <div>Session shell</div>
        {children}
      </QueryClientProvider>
    )
  }
  return render(<AssistantSettingsRoute />, { wrapper: Wrapper })
}

describe('Assistant settings', () => {
  beforeEach(() => {
    get.mockReset()
    disconnect.mockReset()
    logout.mockReset()
  })

  it('shows a loading skeleton', () => {
    get.mockReturnValue(new Promise(() => undefined))
    renderPage()
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull()
  })

  it('shows an error and retries', async () => {
    get.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce({ enabled: false })
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByText('Could not load the assistant connection.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Assistant connections are turned off.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Connect' })).not.toBeInTheDocument()
  })

  it('offers Connect when the flag is on and the grant is absent', async () => {
    get.mockResolvedValue({ enabled: true, status: 'none', slug: null, connectedAt: null })
    renderPage()
    const link = await screen.findByRole('link', { name: 'Connect' })
    expect(link.getAttribute('href')).toContain('/auth/assistant/connect')
    expect(document.querySelector('.lucide-bot')).not.toBeNull()
    expect(screen.getByText('Connect your assistant.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Assistant Connector' })).toBeInTheDocument()
  })

  it('disconnects without leaving the session shell', async () => {
    get
      .mockResolvedValueOnce({
        enabled: true,
        status: 'connected',
        slug: 'grantslug',
        connectedAt: '2026-10-01T00:00:00.000Z',
      })
      .mockResolvedValue({
        enabled: true,
        status: 'revoked',
        slug: 'grantslug',
        connectedAt: null,
      })
    disconnect.mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(await screen.findByText('Disconnected')).toBeInTheDocument()
    expect(screen.getByText('Session shell')).toBeInTheDocument()
    expect(disconnect).toHaveBeenCalledOnce()
    expect(logout).not.toHaveBeenCalled()
  })
})
