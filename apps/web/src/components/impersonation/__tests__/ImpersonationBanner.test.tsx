import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { ImpersonationBanner } from '@/components/impersonation/ImpersonationBanner'
import type { SessionImpersonation } from '@quiver/types'

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    me: { stopImpersonation: vi.fn() },
  }),
}))

const impersonation: SessionImpersonation = {
  actorUserId: 1,
  actorEmail: 'ops@example.com',
  actingAsUserId: 9,
  actingAsEmail: 'jane@acme.com',
}

function renderBanner(props: ComponentProps<typeof ImpersonationBanner>) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <ImpersonationBanner {...props} />
    </QueryClientProvider>,
  )
}

describe('ImpersonationBanner', () => {
  it('renders impersonation copy with a PHI-elevated note and an exit button', () => {
    renderBanner({
      impersonation,
      orgName: 'Acme',
      phiElevated: true,
    })
    expect(screen.getByRole('status')).toHaveTextContent('Viewing as jane@acme.com')
    expect(screen.getByRole('status')).toHaveTextContent('signed in as ops@example.com')
    expect(screen.getByRole('status')).toHaveTextContent('PHI access is elevated')
    expect(screen.getByRole('button', { name: 'Exit impersonation' })).toBeInTheDocument()
  })

  it('renders a cross-org PHI notice without an exit button when not impersonating', () => {
    renderBanner({
      impersonation: null,
      orgName: 'Acme',
      phiElevated: true,
    })
    expect(screen.getByRole('status')).toHaveTextContent(
      'PHI access is elevated for this organization',
    )
    expect(screen.getByRole('status')).toHaveTextContent('Acme')
    expect(screen.getByRole('status')).toHaveTextContent('platform cross-org grant')
    expect(screen.queryByRole('button', { name: 'Exit impersonation' })).not.toBeInTheDocument()
  })

  it('renders nothing when not impersonating and PHI is not elevated', () => {
    const { container } = renderBanner({
      impersonation: null,
      orgName: 'Acme',
      phiElevated: false,
    })
    expect(container).toBeEmptyDOMElement()
  })
})
