import { ApiError } from '@quiver/api-client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionKeepAlive } from '@/hooks/useSessionKeepAlive'
import {
  clinicalPracticeStorageKey,
  writeClinicalPracticeSlug,
} from '@/lib/clinicalPracticeStorage'

const refresh = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    auth: { refresh },
  }),
}))

function Harness({ enabled }: { enabled: boolean }) {
  useSessionKeepAlive(enabled)
  return null
}

describe('useSessionKeepAlive', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    refresh.mockReset()
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    sessionStorage.clear()
  })

  it('calls auth.refresh after the keep-alive delay and reschedules from expiresIn', async () => {
    refresh.mockResolvedValue({ expiresIn: 3600, cognitoSub: 'sub-1' })
    const qc = new QueryClient()
    render(
      <QueryClientProvider client={qc}>
        <Harness enabled />
      </QueryClientProvider>,
    )

    expect(refresh).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_700_000)
    })
    expect(refresh).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_700_000)
    })
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('clears the full query cache on 401', async () => {
    refresh.mockRejectedValue(
      new ApiError({ type: 'about:blank', title: 'Unauthorized', status: 401 }),
    )
    const qc = new QueryClient()
    qc.setQueryData(['session', null], { principal: { slug: 'net-user' } })
    qc.setQueryData(['cdr', 'patients'], [{ id: 1 }])
    writeClinicalPracticeSlug('net-user', 'arrow-network', 'hub')

    render(
      <QueryClientProvider client={qc}>
        <Harness enabled />
      </QueryClientProvider>,
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_700_000)
    })
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(qc.getQueryData(['session', null])).toBeUndefined()
    expect(qc.getQueryData(['cdr', 'patients'])).toBeUndefined()
    expect(sessionStorage.getItem(clinicalPracticeStorageKey('net-user', 'arrow-network'))).toBeNull()
  })

  it('does not schedule when disabled', async () => {
    const qc = new QueryClient()
    render(
      <QueryClientProvider client={qc}>
        <Harness enabled={false} />
      </QueryClientProvider>,
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000_000)
    })
    expect(refresh).not.toHaveBeenCalled()
  })
})
