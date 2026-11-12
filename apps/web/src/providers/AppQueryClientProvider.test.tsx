import { ApiError } from '@quiver/api-client'
import { ACTIVE_ORG_UNAVAILABLE } from '@quiver/types'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ACTIVE_ORG_RECOVERY_KEY } from '@/lib/abandonActiveOrg'
import {
  clinicalPracticeStorageKey,
  writeClinicalPracticeSlug,
} from '@/lib/clinicalPracticeStorage'
import { AppQueryClientProvider } from './AppQueryClientProvider'

describe('AppQueryClientProvider active organization', () => {
  it('does not retry the failure, clears the cache, and reloads once', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    writeClinicalPracticeSlug('ada', 'hat', 'clinic')
    let rowCalls = 0
    let sessionCalls = 0
    function Probe() {
      const client = useQueryClient()
      useQuery({
        queryKey: ['session', null],
        queryFn: async () => {
          sessionCalls += 1
          return { principal: { slug: 'ada', needsOrgSelection: true } }
        },
      })
      useQuery({
        queryKey: ['row'],
        queryFn: async () => {
          rowCalls += 1
          if (rowCalls === 1) client.setQueryData(['kept'], { phi: true })
          throw new ApiError({
            type: ACTIVE_ORG_UNAVAILABLE,
            title: 'Active organization no longer available',
            status: 403,
          })
        },
      })
      return null
    }
    let seen: ReturnType<typeof useQueryClient> | null = null
    function Capture() {
      seen = useQueryClient()
      return <Probe />
    }
    render(
      <AppQueryClientProvider>
        <Capture />
      </AppQueryClientProvider>,
    )
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'))
    expect(sessionCalls).toBeLessThanOrEqual(2)
    expect(seen!.getQueryData(['kept'])).toBeUndefined()
    const reads = rowCalls
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(rowCalls).toBe(reads)
    expect(reads).toBeLessThanOrEqual(2)
    expect(sessionStorage.getItem(clinicalPracticeStorageKey('ada', 'hat'))).toBeNull()
    expect(assign).toHaveBeenCalledTimes(1)
  })

  it('clears clinical storage when the session itself is refused before it is cached', async () => {
    sessionStorage.removeItem(ACTIVE_ORG_RECOVERY_KEY)
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    writeClinicalPracticeSlug('ada', 'hat', 'clinic')
    function Probe() {
      useQuery({
        queryKey: ['session', null],
        queryFn: async () => {
          throw new ApiError({
            type: ACTIVE_ORG_UNAVAILABLE,
            title: 'Active organization no longer available',
            status: 403,
          })
        },
      })
      return null
    }
    render(
      <AppQueryClientProvider>
        <Probe />
      </AppQueryClientProvider>,
    )
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'))
    expect(sessionStorage.getItem(clinicalPracticeStorageKey('ada', 'hat'))).toBeNull()
    expect(assign).toHaveBeenCalledTimes(1)
  })

  it('does not navigate again after a recovery reload still sees the refusal', async () => {
    sessionStorage.setItem(ACTIVE_ORG_RECOVERY_KEY, '1')
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    writeClinicalPracticeSlug('ada', 'hat', 'clinic')
    function Probe() {
      useQuery({
        queryKey: ['session', null],
        queryFn: async () => {
          throw new ApiError({
            type: ACTIVE_ORG_UNAVAILABLE,
            title: 'Active organization no longer available',
            status: 403,
          })
        },
      })
      return null
    }
    render(
      <AppQueryClientProvider>
        <Probe />
      </AppQueryClientProvider>,
    )
    await waitFor(() =>
      expect(sessionStorage.getItem(clinicalPracticeStorageKey('ada', 'hat'))).toBeNull(),
    )
    expect(assign).not.toHaveBeenCalled()
  })
})
