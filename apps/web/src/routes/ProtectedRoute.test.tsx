import { usePresenter } from '@/features/presenter'
import { useSessionQuery } from '@/hooks/useSession'
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ProtectedRoute } from './ProtectedRoute'

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: vi.fn(),
}))

vi.mock('@/hooks/useSessionKeepAlive', () => ({
  useSessionKeepAlive: () => undefined,
}))

const carePresenter = {
  start: vi.fn(),
  resume: vi.fn(),
  heartbeat: vi.fn(),
  recordScreen: vi.fn(),
  suspend: vi.fn(),
  end: vi.fn(),
}

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({ carePresenter }),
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

describe('ProtectedRoute and the patient display (QVR-213)', () => {
  const SIGNED_IN = {
    data: { principal: { needsOrgSelection: false }, impersonation: null },
    isLoading: false,
    isError: false,
  } as ReturnType<typeof useSessionQuery>

  let presenter: ReturnType<typeof usePresenter>
  function Capture() {
    presenter = usePresenter()
    return <div>chart</div>
  }

  beforeEach(() => {
    session.mockReset()
    vi.clearAllMocks()
    window.sessionStorage.clear()
    carePresenter.end.mockResolvedValue({})
    carePresenter.heartbeat.mockResolvedValue({ status: 'active' })
    carePresenter.suspend.mockResolvedValue({})
  })

  it('clears the display and ends the session when a failed session refetch redirects to sign-in', async () => {
    const wall = {
      closed: false,
      postMessage: vi.fn(),
      close: vi.fn(),
      location: { href: 'about:blank' },
    }
    vi.spyOn(window, 'open').mockReturnValue(wall as unknown as Window)
    carePresenter.start.mockResolvedValue({
      session: {
        slug: 'a'.repeat(24),
        status: 'active',
        visit: { slug: 'c'.repeat(24), appointmentTypeKey: null },
      },
      label: { givenName: 'Test', familyName: 'Person', dateOfBirth: null },
    })
    session.mockReturnValue(SIGNED_IN)
    const tree = () => (
      <MemoryRouter initialEntries={['/clinical-review']}>
        <Routes>
          <Route path="/auth/initiate" element={<div>sign-in</div>} />
          <Route element={<ProtectedRoute />}>
            <Route path="/clinical-review" element={<Capture />} />
          </Route>
        </Routes>
      </MemoryRouter>
    )
    const view = render(tree())
    await act(async () => {
      await presenter.start({
        patientSlug: 'b'.repeat(24),
        visitSlug: 'c'.repeat(24),
        xOrgContext: undefined,
      })
    })
    expect(presenter.session).not.toBeNull()

    // A brief network drop fails the background refetch of the session.
    session.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
    } as ReturnType<typeof useSessionQuery>)
    await act(async () => {
      view.rerender(tree())
    })

    expect(screen.getByText('sign-in')).toBeTruthy()
    const types = wall.postMessage.mock.calls.map((c) => (c[0] as { type: string }).type)
    expect(types).toContain('end')
    for (const call of wall.postMessage.mock.calls) expect(call[1]).not.toBe('*')
    expect(carePresenter.end).toHaveBeenCalledWith('a'.repeat(24), 'session_expired', undefined)
    expect(window.sessionStorage.length).toBe(0)
  })
})
