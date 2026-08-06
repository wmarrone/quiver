import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { RequirePhiAccess } from '@/routes/RequirePhiAccess'

const mockUseSessionQuery = vi.fn()

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => mockUseSessionQuery(),
}))

function principal(canAccessPhi: boolean) {
  return {
    id: 1,
    slug: 'u',
    email: 'u@example.com',
    firstName: 'U',
    lastName: 'Ser',
    orgId: 1,
    orgSlug: 'org',
    orgType: 2,
    isAdmin: false,
    isProvider: false,
    cognitoSub: null,
    canAccessPhi,
    homeUserId: 1,
    homeOrgId: 1,
    homeOrgType: 2,
    homeIsAdmin: false,
  }
}

describe('RequirePhiAccess', () => {
  it('renders children when canAccessPhi is true', () => {
    mockUseSessionQuery.mockReturnValue({
      data: { principal: principal(true), impersonation: null },
      isLoading: false,
      isError: false,
    })
    render(
      <MemoryRouter initialEntries={['/phi']}>
        <Routes>
          <Route element={<RequirePhiAccess />}>
            <Route path="/phi" element={<div>PHI content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByText('PHI content')).toBeInTheDocument()
  })

  it('shows fallback when canAccessPhi is false', () => {
    mockUseSessionQuery.mockReturnValue({
      data: { principal: principal(false), impersonation: null },
      isLoading: false,
      isError: false,
    })
    render(
      <MemoryRouter initialEntries={['/phi']}>
        <Routes>
          <Route element={<RequirePhiAccess />}>
            <Route path="/phi" element={<div>PHI content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByText('Not available in this organization context')).toBeInTheDocument()
    expect(screen.queryByText('PHI content')).not.toBeInTheDocument()
  })
})
