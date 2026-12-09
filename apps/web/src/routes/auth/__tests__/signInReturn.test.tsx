import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthInitiatePage } from '../AuthInitiatePage'
import { SelectOrgPage } from '../SelectOrgPage'

const initiateMock = vi.fn()
const otpStartMock = vi.fn()
const otpVerifyMock = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    auth: {
      initiate: initiateMock,
      otpStart: otpStartMock,
      otpVerify: otpVerifyMock,
    },
  }),
}))

const useSessionQueryMock = vi.fn()
vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => useSessionQueryMock(),
}))

const useMyOrgsQueryMock = vi.fn()
const setActiveMutateAsyncMock = vi.fn()
vi.mock('@/hooks/useMyOrgs', () => ({
  useMyOrgsQuery: () => useMyOrgsQueryMock(),
  useSetActiveOrgMutation: () => ({
    mutateAsync: setActiveMutateAsyncMock,
    isPending: false,
  }),
}))

function DestinationEcho() {
  const loc = useLocation()
  return <div data-testid="dest">{`${loc.pathname}${loc.search}`}</div>
}

describe('Sign-in & multi-membership return (QVR-245 AC 13)', () => {
  beforeEach(() => {
    initiateMock.mockReset()
    otpStartMock.mockReset()
    otpVerifyMock.mockReset()
    useSessionQueryMock.mockReset()
    useMyOrgsQueryMock.mockReset()
    setActiveMutateAsyncMock.mockReset()
  })

  it('AuthInitiatePage sends pathname + validated practice only (dropping auth_error) on initiate and otpVerify', async () => {
    const user = userEvent.setup()
    const expectedNext =
      '/clinical-review/pat000000000000000000001/visits/vis000000000000000000001?practice=org000000000000000000001'
    initiateMock.mockResolvedValue({
      redirectUrl: 'https://auth.example.invalid/login',
      signInOptions: { emailOtp: true },
    })
    otpStartMock.mockResolvedValue({ otpAttemptId: 'attempt1' })
    otpVerifyMock.mockResolvedValue({ ok: false, next: expectedNext })

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/auth/initiate',
            state: {
              from: {
                pathname:
                  '/clinical-review/pat000000000000000000001/visits/vis000000000000000000001',
                search: '?practice=org000000000000000000001&auth_error=session_expired&junk=2',
              },
            },
          },
        ]}
      >
        <Routes>
          <Route path="/auth/initiate" element={<AuthInitiatePage />} />
        </Routes>
      </MemoryRouter>,
    )

    await user.type(screen.getByLabelText(/email/i), 'clinician@example.invalid')
    await user.click(screen.getByRole('button', { name: /continue/i }))

    await waitFor(() => {
      expect(initiateMock).toHaveBeenCalledWith({
        email: 'clinician@example.invalid',
        next: expectedNext,
      })
    })

    await user.click(screen.getByRole('button', { name: /email me a code/i }))
    await user.type(screen.getByLabelText(/one-time code/i), '123456')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    await waitFor(() => {
      expect(otpVerifyMock).toHaveBeenCalledWith({
        otpAttemptId: 'attempt1',
        email: 'clinician@example.invalid',
        code: '123456',
        next: expectedNext,
      })
    })
  })

  it('SelectOrgPage converts same-origin absolute next URL into path + practice after org selection', async () => {
    const user = userEvent.setup()
    const visitPath =
      '/clinical-review/pat000000000000000000001/visits/vis000000000000000000001?practice=org000000000000000000001'
    const absoluteNext = `${window.location.origin}${visitPath}`

    useSessionQueryMock.mockReturnValue({
      data: { principal: { needsOrgSelection: true } },
      isLoading: false,
    })
    useMyOrgsQueryMock.mockReturnValue({
      data: {
        orgs: [
          {
            orgSlug: 'org000000000000000000001',
            orgName: 'Alpha Practice',
            orgType: 2,
            isPracticeGroup: false,
            isAdmin: false,
            isProvider: true,
            ehrSystem: null,
            ehrPracticeId: null,
          },
        ],
      },
      isLoading: false,
    })
    setActiveMutateAsyncMock.mockResolvedValue(undefined)

    render(
      <MemoryRouter
        initialEntries={[`/auth/select-org?next=${encodeURIComponent(absoluteNext)}`]}
      >
        <Routes>
          <Route path="/auth/select-org" element={<SelectOrgPage />} />
          <Route path="/clinical-review/*" element={<DestinationEcho />} />
        </Routes>
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: /alpha practice/i }))
    await user.click(screen.getByRole('button', { name: /continue/i }))

    await waitFor(() => {
      expect(screen.getByTestId('dest')).toHaveTextContent(visitPath)
    })
  })
})
