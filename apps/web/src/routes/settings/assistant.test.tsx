import AssistantSettingsRoute from '@/routes/settings/assistant'
import { PLATFORM_ORG_TYPE_CODE, type AssistantGrantResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.fn()
const disconnect = vi.fn()
const downgradeToRead = vi.fn()
const logout = vi.fn()
const currentSession = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    assistantGrant: { get, disconnect, downgradeToRead },
    auth: { logout, currentSession },
  }),
}))

const MCP_URL = 'https://api.example.com/mcp'

function enabled(
  overrides: Partial<Extract<AssistantGrantResponse, { enabled: true }>> = {},
): AssistantGrantResponse {
  return {
    enabled: true,
    status: 'none',
    slug: null,
    connectedAt: null,
    connectedVia: null,
    canConnect: true,
    mcpUrl: MCP_URL,
    accessLevel: null,
    connectors: [
      { kind: 'grok_bot', name: 'Grok Bot (Cursor)' },
      { kind: 'claude', name: 'Claude' },
    ],
    ...overrides,
  }
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <div>Session shell</div>
          {children}
        </QueryClientProvider>
      </MemoryRouter>
    )
  }
  return render(<AssistantSettingsRoute />, { wrapper: Wrapper })
}

describe('Assistant settings', () => {
  beforeEach(() => {
    get.mockReset()
    disconnect.mockReset()
    logout.mockReset()
    currentSession.mockReset()
    currentSession.mockResolvedValue({ principal: { homeOrgType: 2 } })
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
    expect(screen.queryByRole('link', { name: 'Check sign-in' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Quiver server URL')).not.toBeInTheDocument()
  })

  it('gives setup steps for each approved assistant and the server URL to paste', async () => {
    get.mockResolvedValue(enabled())
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Assistant Connector' })).toBeInTheDocument()
    expect(screen.getByLabelText('Quiver server URL')).toHaveValue(MCP_URL)
    expect(screen.getByRole('heading', { name: 'Claude' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Grok Bot' })).toBeInTheDocument()
    expect(screen.getByText(/Settings → Connectors/)).toBeInTheDocument()
    expect(screen.getByText('Grok Bot (Cursor)')).toBeInTheDocument()
    expect(screen.getByText('No assistant is connected.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Connect' })).not.toBeInTheDocument()
    const check = screen.getByRole('link', { name: 'Check sign-in' })
    expect(check.getAttribute('href')).toContain('/auth/assistant/connect')
    expect(screen.getByText(/It does not connect one/)).toBeInTheDocument()
  })

  it('shows only the assistants this environment approves', async () => {
    get.mockResolvedValue(enabled({ connectors: [{ kind: 'claude', name: 'Claude' }] }))
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Claude' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Grok Bot' })).not.toBeInTheDocument()
  })

  it('says so when no assistant is approved, and gives no steps', async () => {
    get.mockResolvedValue(enabled({ connectors: [] }))
    renderPage()
    expect(await screen.findByText('No assistants are approved here yet.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Quiver server URL')).not.toBeInTheDocument()
  })

  it('tells a platform operator they cannot connect, with no steps or sign-in check', async () => {
    get.mockResolvedValue(enabled({ canConnect: false }))
    renderPage()
    expect(
      await screen.findByText('Platform operator accounts cannot connect an assistant.'),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('Quiver server URL')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Check sign-in' })).not.toBeInTheDocument()
  })

  it('does not point a passed sign-in check at steps when none are approved', async () => {
    get.mockResolvedValue(
      enabled({
        status: 'connected',
        slug: 'grantslug',
        connectedAt: '2026-10-01T00:00:00.000Z',
        connectedVia: 'settings',
        connectors: [],
      }),
    )
    renderPage()
    expect(await screen.findByText(/Your sign-in check passed/)).toBeInTheDocument()
    expect(screen.queryByText(/Follow the steps below/)).not.toBeInTheDocument()
    expect(
      screen.getByText(
        'No assistant is approved in this environment yet, so there is nothing to connect. Ask your Quiver administrator.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('Quiver server URL')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear sign-in check' })).toBeInTheDocument()
  })

  it('points a passed sign-in check at the approved assistant steps', async () => {
    get.mockResolvedValue(
      enabled({
        status: 'connected',
        slug: 'grantslug',
        connectedAt: '2026-10-01T00:00:00.000Z',
        connectedVia: 'settings',
        connectors: [{ kind: 'claude', name: 'Claude' }],
      }),
    )
    renderPage()
    expect(await screen.findByText(/Your sign-in check passed/)).toBeInTheDocument()
    expect(
      screen.getByText('Follow the steps below in your assistant to connect it.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Claude' })).toBeInTheDocument()
    expect(screen.getByText(/Settings → Connectors/)).toBeInTheDocument()
  })

  it('does not call a passed sign-in check a connection', async () => {
    get
      .mockResolvedValueOnce(
        enabled({
          status: 'connected',
          slug: 'grantslug',
          connectedAt: '2026-10-01T00:00:00.000Z',
          connectedVia: 'settings',
        }),
      )
      .mockResolvedValue(enabled({ status: 'revoked', slug: 'grantslug' }))
    disconnect.mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByText(/Your sign-in check passed/)).toBeInTheDocument()
    expect(screen.getByText(/No assistant is connected\./)).toBeInTheDocument()
    expect(screen.queryByText(/An assistant is connected/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Quiver server URL')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear sign-in check' }))
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('disconnects a real assistant without leaving the session shell, and hides the check', async () => {
    get
      .mockResolvedValueOnce(
        enabled({
          status: 'connected',
          slug: 'grantslug',
          connectedAt: '2026-10-01T00:00:00.000Z',
          connectedVia: 'assistant',
        }),
      )
      .mockResolvedValue(enabled({ status: 'revoked', slug: 'grantslug' }))
    disconnect.mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByText(/An assistant is connected/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Check sign-in' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(
      await screen.findByText('No assistant is connected. The last connection was disconnected.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Session shell')).toBeInTheDocument()
    expect(disconnect).toHaveBeenCalledOnce()
    expect(logout).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Switch to read only' })).not.toBeInTheDocument()
  })

  it('switches a read-and-write connection to read only', async () => {
    get.mockResolvedValue(
      enabled({
        status: 'connected',
        slug: 'grantslug',
        connectedAt: '2026-10-01T00:00:00.000Z',
        connectedVia: 'assistant',
        accessLevel: 'read_write',
      }),
    )
    downgradeToRead.mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByText(/Read and make changes/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Switch to read only' }))
    expect(downgradeToRead).toHaveBeenCalledOnce()
  })

  it('shows Platform operator reach notice alongside connect steps when operator assistant is enabled', async () => {
    currentSession.mockResolvedValue({ principal: { homeOrgType: PLATFORM_ORG_TYPE_CODE } })
    get.mockResolvedValue(enabled({ canConnect: true }))
    renderPage()
    expect(await screen.findByText('Platform operator reach')).toBeInTheDocument()
    expect(screen.getByLabelText('Quiver server URL')).toHaveValue(MCP_URL)
  })
})
