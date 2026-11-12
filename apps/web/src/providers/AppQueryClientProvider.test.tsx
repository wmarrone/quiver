import { ApiError } from '@quiver/api-client'
import { ACTIVE_ORG_UNAVAILABLE } from '@quiver/types'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AppQueryClientProvider } from './AppQueryClientProvider'

describe('AppQueryClientProvider active organization', () => {
  it('does not retry the failure, clears the cache, and refetches the session', async () => {
    let rowCalls = 0
    let sessionCalls = 0
    function Probe() {
      const client = useQueryClient()
      useQuery({
        queryKey: ['session', null],
        queryFn: async () => {
          sessionCalls += 1
          return { principal: { needsOrgSelection: true } }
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
    await waitFor(() => expect(sessionCalls).toBeGreaterThanOrEqual(2))
    expect(seen!.getQueryData(['kept'])).toBeUndefined()
    const reads = rowCalls
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(rowCalls).toBe(reads)
    expect(reads).toBeLessThanOrEqual(2)
  })
})
