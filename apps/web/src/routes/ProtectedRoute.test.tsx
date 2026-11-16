import { useSessionQuery } from '@/hooks/useSession'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ProtectedRoute } from './ProtectedRoute'

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: vi.fn(),
}))

vi.mock('@/hooks/useSessionKeepAlive', () => ({
  useSessionKeepAlive: () => undefined,
}))

const session = vi.mocked(useSessionQuery)

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/auth/select-org" element={<SelectOrg />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/iwms/locations" element={<div>locations</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

function SelectOrg() {
  const location = useLocation()
  return <div>{`select-org ${location.search}`}</div>
}

describe('ProtectedRoute org selection', () => {
  beforeEach(() => {
    session.mockReset()
  })

  it('opens the org switcher when the hat is not a live membership', () => {
    session.mockReturnValue({
      data: { principal: { needsOrgSelection: true }, impersonation: null },
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useSessionQuery>)
    renderAt('/iwms/locations?tab=open')
    expect(screen.getByText('select-org ?next=%2Fiwms%2Flocations%3Ftab%3Dopen')).toBeTruthy()
    expect(screen.queryByText('locations')).toBeNull()
  })
})
