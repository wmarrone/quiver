import { HomeRedirect } from '@/routes/HomeRedirect'
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

function LocationDisplay() {
  const { pathname } = useLocation()
  return <div data-testid="pathname">{pathname}</div>
}

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({
    data: {
      principal: {
        id: 1,
        slug: 'user-1',
        email: 'a@b.com',
        firstName: 'A',
        lastName: 'B',
        orgId: 10,
        orgSlug: 'practice',
        orgType: 2,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 10,
        homeOrgType: 2,
        homeIsAdmin: false,
      },
      impersonation: null,
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => ({
    data: {
      features: ['cdr.clinical-review.read'],
    },
    isLoading: false,
    isError: false,
  }),
}))

describe('HomeRedirect', () => {
  it('redirects to the first accessible nav item for the current shell', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/clinical-review" element={<LocationDisplay />} />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(document.querySelector('[data-testid="pathname"]')?.textContent).toBe(
        '/clinical-review',
      )
    })
  })
})
