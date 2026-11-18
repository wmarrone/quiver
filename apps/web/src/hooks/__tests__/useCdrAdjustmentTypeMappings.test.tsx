import { useCdrAdjustmentTypeMappingsQuery } from '@/hooks/useCdrAdjustmentTypeMappings'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  listAdjustmentTypeMappings: vi.fn(),
}))

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    cdr: {
      listAdjustmentTypeMappings: mocks.listAdjustmentTypeMappings,
    },
  }),
}))

function list(currentRevision: number, recomputedRevision: number, example: string | null) {
  return {
    rows: [
      {
        adjustmentType: 'SAMPLE',
        role: null,
        slug: null,
        rowCount: 1,
        totalAmountCents: -100,
        lastSeenMonth: null,
        example,
      },
    ],
    mappedCount: 0,
    totalCount: 1,
    unmappedCount: 1,
    unmappedAmountCents: -100,
    noTypeCount: 0,
    noTypeAmountCents: 0,
    otherTypeCount: 1,
    currentRevision,
    recomputedRevision,
  }
}

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MemoryRouter>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </MemoryRouter>
    )
  }
}

describe('useCdrAdjustmentTypeMappingsQuery', () => {
  beforeEach(() => {
    mocks.listAdjustmentTypeMappings.mockReset()
  })

  it('polls without examples while dirty, then refetches examples once the revision is clean', async () => {
    const examples: boolean[] = []
    mocks.listAdjustmentTypeMappings.mockImplementation(
      async (_context: unknown, options?: { includeExamples?: boolean }) => {
        const withExamples = options?.includeExamples !== false
        examples.push(withExamples)
        if (examples.length === 1) return list(2, 1, 'seed')
        if (!withExamples) return list(2, 2, null)
        return list(2, 2, 'after')
      },
    )

    const { result } = renderHook(() => useCdrAdjustmentTypeMappingsQuery(), {
      wrapper: wrapper(),
    })
    await waitFor(() => expect(result.current.data?.currentRevision).toBe(2))
    expect(result.current.data?.rows[0]?.example).toBe('seed')

    await result.current.refetch()
    await waitFor(() => expect(result.current.data?.rows[0]?.example).toBe('after'))
    expect(examples).toEqual([true, false, true])
    expect(result.current.data?.currentRevision).toBe(result.current.data?.recomputedRevision)
  })

  it('keeps examples off while a poll still sees a dirty revision', async () => {
    const examples: boolean[] = []
    mocks.listAdjustmentTypeMappings.mockImplementation(
      async (_context: unknown, options?: { includeExamples?: boolean }) => {
        const withExamples = options?.includeExamples !== false
        examples.push(withExamples)
        return list(3, 1, withExamples ? 'seed' : null)
      },
    )

    const { result } = renderHook(() => useCdrAdjustmentTypeMappingsQuery(), {
      wrapper: wrapper(),
    })
    await waitFor(() => expect(result.current.data?.rows[0]?.example).toBe('seed'))
    await result.current.refetch()
    await waitFor(() => expect(result.current.data?.rows[0]?.example).toBeNull())
    expect(examples).toEqual([true, false])
  })
})
