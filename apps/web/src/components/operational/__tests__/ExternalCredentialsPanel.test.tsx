import { testApiBase } from '@/__tests__/test-utils'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type {
  ExternalCredentialResponse,
  ExternalCredentialRotationResponse,
} from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router-dom'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}))

const activeCredential: ExternalCredentialResponse = {
  id: 1,
  slug: 'credslug123456789012345',
  orgId: 10,
  hostType: 'vendor',
  hostSlug: 'vendorslug123456789012',
  hostLabel: 'Acme Hearing',
  label: 'Warranty portal',
  portalUrl: 'https://portal.example.com',
  username: 'acme',
  passwordPreview: 'pass…rd12',
  passwordRotatedAt: '2026-01-01T00:00:00.000Z',
  notes: null,
  deactivatedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

let credentials: ExternalCredentialResponse[] = [activeCredential]
let lastCreateBody: unknown = null
let lastPatchBody: unknown = null
let lastRotateBody: unknown = null
let rotations: ExternalCredentialRotationResponse[] = [
  {
    id: 1,
    rotatedAt: '2026-01-01T00:00:00.000Z',
    rotatedByUserSlug: 'userslug12345678901234',
    passwordPreview: 'pass…rd12',
    note: 'Initial set',
  },
]

const server = setupServer(
  http.get(`${testApiBase}/api/external-credentials`, ({ request }) => {
    const url = new URL(request.url)
    const includeDeactivated = url.searchParams.get('includeDeactivated') === 'true'
    const rows = includeDeactivated
      ? credentials
      : credentials.filter((c) => c.deactivatedAt == null)
    return HttpResponse.json(rows)
  }),
  http.post(`${testApiBase}/api/external-credentials`, async ({ request }) => {
    const body = (await request.json()) as {
      label: string
      password: string
      username?: string | null
      portalUrl?: string | null
    }
    lastCreateBody = body
    if (body.label === 'bad-url') {
      return HttpResponse.json(
        {
          type: 'about:blank',
          title: 'Invalid request',
          status: 400,
          detail: 'must be a valid URL',
        },
        { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
      )
    }
    const created: ExternalCredentialResponse = {
      ...activeCredential,
      id: 99,
      slug: 'credslugnew123456789012',
      label: body.label,
      username: body.username ?? null,
      portalUrl: body.portalUrl ?? null,
      passwordPreview: 'newp…pass',
    }
    credentials = [...credentials, created]
    return HttpResponse.json(created, { status: 201 })
  }),
  http.patch(`${testApiBase}/api/external-credentials/:slug`, async ({ params, request }) => {
    const body = (await request.json()) as Partial<ExternalCredentialResponse>
    lastPatchBody = body
    const slug = String(params.slug)
    credentials = credentials.map((c) =>
      c.slug === slug
        ? {
            ...c,
            label: body.label ?? c.label,
            username: body.username !== undefined ? body.username : c.username,
            portalUrl: body.portalUrl !== undefined ? body.portalUrl : c.portalUrl,
            notes: body.notes !== undefined ? body.notes : c.notes,
          }
        : c,
    )
    const updated = credentials.find((c) => c.slug === slug)!
    return HttpResponse.json(updated)
  }),
  http.put(`${testApiBase}/api/external-credentials/:slug/secret`, async ({ params, request }) => {
    const body = (await request.json()) as { password: string; note?: string | null }
    lastRotateBody = body
    const slug = String(params.slug)
    credentials = credentials.map((c) =>
      c.slug === slug
        ? {
            ...c,
            passwordPreview: 'rota…pass',
            passwordRotatedAt: '2026-02-01T00:00:00.000Z',
          }
        : c,
    )
    rotations = [
      {
        id: 2,
        rotatedAt: '2026-02-01T00:00:00.000Z',
        rotatedByUserSlug: 'userslug12345678901234',
        passwordPreview: 'rota…pass',
        note: body.note ?? null,
      },
      ...rotations,
    ]
    return HttpResponse.json(credentials.find((c) => c.slug === slug)!)
  }),
  http.get(`${testApiBase}/api/external-credentials/:slug/rotations`, () =>
    HttpResponse.json(rotations),
  ),
  http.post(`${testApiBase}/api/external-credentials/:slug/reveal`, () =>
    HttpResponse.json({ username: 'acme', password: 'revealed-secret' }),
  ),
  http.delete(`${testApiBase}/api/external-credentials/:slug`, () =>
    new HttpResponse(null, { status: 204 }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  credentials = [activeCredential]
  rotations = [
    {
      id: 1,
      rotatedAt: '2026-01-01T00:00:00.000Z',
      rotatedByUserSlug: 'userslug12345678901234',
      passwordPreview: 'pass…rd12',
      note: 'Initial set',
    },
  ]
  lastCreateBody = null
  lastPatchBody = null
  lastRotateBody = null
  vi.mocked(toast.error).mockClear()
  vi.mocked(toast.success).mockClear()
})
afterAll(() => server.close())

function renderPanel() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ExternalCredentialsPanel
            inline
            hostType="vendor"
            hostSlug="vendorslug123456789012"
            hostLabel="Acme Hearing"
          />
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('ExternalCredentialsPanel', () => {
  it('lists credentials with password previews', async () => {
    renderPanel()
    expect(await screen.findByText('Warranty portal')).toBeInTheDocument()
    expect(screen.getByText('pass…rd12')).toBeInTheDocument()
    expect(screen.getByText('acme')).toBeInTheDocument()
  })

  it('creates a credential via the form dialog', async () => {
    const user = userEvent.setup()
    renderPanel()
    await screen.findByText('Warranty portal')

    await user.click(screen.getByRole('button', { name: /add credential/i }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Add external credential')).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText(/^Description$/i), 'Billing portal')
    await user.type(within(dialog).getByLabelText(/^Username$/i), 'billing')
    await user.type(within(dialog).getByLabelText(/^Password$/i), 'password99')
    await user.click(within(dialog).getByRole('button', { name: /^Save$/i }))

    await waitFor(() => {
      expect(lastCreateBody).toMatchObject({
        label: 'Billing portal',
        username: 'billing',
        password: 'password99',
        hostType: 'vendor',
        hostSlug: 'vendorslug123456789012',
      })
    })
    expect(toast.success).toHaveBeenCalledWith('Credential saved.')
    expect(await screen.findByText('Billing portal')).toBeInTheDocument()
  })

  it('edits metadata via PATCH', async () => {
    const user = userEvent.setup()
    renderPanel()
    await screen.findByText('Warranty portal')

    await user.click(screen.getByRole('button', { name: /edit warranty portal/i }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Edit credential')).toBeInTheDocument()

    const label = within(dialog).getByLabelText(/^Label$/i)
    await user.clear(label)
    await user.type(label, 'Updated warranty')
    await user.click(within(dialog).getByRole('button', { name: /^Save$/i }))

    await waitFor(() => {
      expect(lastPatchBody).toMatchObject({ label: 'Updated warranty' })
    })
    expect(toast.success).toHaveBeenCalledWith('Credential updated.')
    expect(await screen.findByText('Updated warranty')).toBeInTheDocument()
  })

  it('rotates password and refreshes history', async () => {
    const user = userEvent.setup()
    renderPanel()
    await screen.findByText('Warranty portal')

    await user.click(screen.getByRole('button', { name: /rotate warranty portal/i }))
    const rotateDialog = await screen.findByRole('dialog')
    await user.type(within(rotateDialog).getByLabelText(/new password/i), 'rotatedpass1')
    await user.type(within(rotateDialog).getByLabelText(/rotation note/i), 'Vendor reset')
    await user.click(within(rotateDialog).getByRole('button', { name: /^Rotate$/i }))

    await waitFor(() => {
      expect(lastRotateBody).toMatchObject({
        password: 'rotatedpass1',
        note: 'Vendor reset',
      })
    })
    expect(toast.success).toHaveBeenCalledWith('Password rotated.')

    await user.click(screen.getByRole('button', { name: /history warranty portal/i }))
    const historyDialog = await screen.findByRole('dialog')
    expect(await within(historyDialog).findByText(/Vendor reset/)).toBeInTheDocument()
    expect(within(historyDialog).getByText('rota…pass')).toBeInTheDocument()
  })

  it('reveals password then clears it on close', async () => {
    const user = userEvent.setup()
    renderPanel()
    await screen.findByText('Warranty portal')

    await user.click(screen.getByRole('button', { name: /reveal warranty portal/i }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /^Reveal$/i }))

    expect(await within(dialog).findByDisplayValue('revealed-secret')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: /^Done$/i }))

    await waitFor(() => {
      expect(screen.queryByDisplayValue('revealed-secret')).not.toBeInTheDocument()
    })
  })

  it('surfaces server detail in toast on 400 create', async () => {
    const user = userEvent.setup()
    renderPanel()
    await screen.findByText('Warranty portal')

    await user.click(screen.getByRole('button', { name: /add credential/i }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/^Description$/i), 'bad-url')
    await user.type(within(dialog).getByLabelText(/^Password$/i), 'password99')
    await user.click(within(dialog).getByRole('button', { name: /^Save$/i }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('must be a valid URL')
    })
  })
})
