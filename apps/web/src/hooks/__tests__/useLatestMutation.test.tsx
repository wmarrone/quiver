import { useLatestMutation } from '@/hooks/useLatestMutation'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function makeWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

describe('useLatestMutation', () => {
  it('retains previous data while pending, swaps in new data on success, and clears on error', async () => {
    const calls: Deferred<string>[] = []
    const { result } = renderHook(
      () =>
        useLatestMutation((label: string) => {
          const d = createDeferred<string>()
          calls.push(d)
          return d.promise.then((res) => `${label}:${res}`)
        }),
      { wrapper: makeWrapper() },
    )

    expect(result.current.data).toBeUndefined()
    expect(result.current.isPending).toBe(false)
    expect(result.current.isError).toBe(false)
    expect(result.current.error).toBeNull()

    // First call pending -> data still undefined.
    act(() => {
      result.current.mutate('v1')
    })
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(result.current.isPending).toBe(true)
    expect(result.current.data).toBeUndefined()

    await act(async () => {
      calls[0]!.resolve('ok')
      await flushMicrotasks()
    })
    await waitFor(() => expect(result.current.isPending).toBe(false))
    expect(result.current.data).toBe('v1:ok')
    expect(result.current.isError).toBe(false)

    // Second call pending -> retains v1:ok while pending.
    act(() => {
      result.current.mutate('v2')
    })
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(result.current.isPending).toBe(true)
    expect(result.current.data).toBe('v1:ok')

    await act(async () => {
      calls[1]!.resolve('ok')
      await flushMicrotasks()
    })
    await waitFor(() => expect(result.current.isPending).toBe(false))
    expect(result.current.data).toBe('v2:ok')

    // Third call fails -> retains v2:ok while pending, then clears data and exposes error.
    act(() => {
      result.current.mutate('v3')
    })
    await waitFor(() => expect(calls).toHaveLength(3))
    expect(result.current.isPending).toBe(true)
    expect(result.current.data).toBe('v2:ok')

    const boom = new Error('simulate failed')
    await act(async () => {
      calls[2]!.reject(boom)
      await flushMicrotasks()
    })
    await waitFor(() => expect(result.current.isPending).toBe(false))
    expect(result.current.data).toBeUndefined()
    expect(result.current.isError).toBe(true)
    expect(result.current.error).toBe(boom)

    // Fourth call recovers cleanly from error state.
    act(() => {
      result.current.mutate('v4')
    })
    await waitFor(() => expect(calls).toHaveLength(4))
    expect(result.current.isPending).toBe(true)
    expect(result.current.isError).toBe(true)

    await act(async () => {
      calls[3]!.resolve('recovered')
      await flushMicrotasks()
    })
    await waitFor(() => expect(result.current.isPending).toBe(false))
    expect(result.current.data).toBe('v4:recovered')
    expect(result.current.isError).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it('drops stale out-of-order resolutions and rejections before and after newer settlement', async () => {
    const calls: Deferred<string>[] = []
    const { result } = renderHook(
      () =>
        useLatestMutation((_input: string) => {
          const d = createDeferred<string>()
          calls.push(d)
          return d.promise
        }),
      { wrapper: makeWrapper() },
    )

    // Baseline settled state.
    act(() => {
      result.current.mutate('init')
    })
    await waitFor(() => expect(calls).toHaveLength(1))
    await act(async () => {
      calls[0]!.resolve('R0')
      await flushMicrotasks()
    })
    await waitFor(() => expect(result.current.data).toBe('R0'))

    // Start #1 (slow), then #2 (newer) while #1 is still pending.
    act(() => {
      result.current.mutate('slow-1')
    })
    act(() => {
      result.current.mutate('fast-2')
    })
    await waitFor(() => expect(calls).toHaveLength(3))
    expect(result.current.isPending).toBe(true)
    expect(result.current.data).toBe('R0')

    // Stale #1 resolves while #2 is still in flight -> ignored; isPending stays true and data stays R0.
    await act(async () => {
      calls[1]!.resolve('R1-stale')
      await flushMicrotasks()
    })
    expect(result.current.isPending).toBe(true)
    expect(result.current.data).toBe('R0')

    // Start #3 before #2 resolves; stale #2 rejects while #3 is pending -> ignored; data stays R0.
    act(() => {
      result.current.mutate('newer-3')
    })
    await waitFor(() => expect(calls).toHaveLength(4))
    await act(async () => {
      calls[2]!.reject(new Error('stale-reject-while-pending'))
      await flushMicrotasks()
    })
    expect(result.current.isPending).toBe(true)
    expect(result.current.data).toBe('R0')
    expect(result.current.isError).toBe(false)

    // #3 resolves -> R3 wins.
    await act(async () => {
      calls[3]!.resolve('R3')
      await flushMicrotasks()
    })
    await waitFor(() => expect(result.current.data).toBe('R3'))
    expect(result.current.isPending).toBe(false)

    // Start #4 (slow) and #5 (fails fast); stale #4 resolves late -> must not revive cleared data.
    act(() => {
      result.current.mutate('slow-4')
    })
    act(() => {
      result.current.mutate('fail-5')
    })
    await waitFor(() => expect(calls).toHaveLength(6))
    const err5 = new Error('latest-fail')
    await act(async () => {
      calls[5]!.reject(err5)
      await flushMicrotasks()
    })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toBeUndefined()
    expect(result.current.error).toBe(err5)

    await act(async () => {
      calls[4]!.resolve('R4-late')
      await flushMicrotasks()
    })
    expect(result.current.data).toBeUndefined()
    expect(result.current.isError).toBe(true)
    expect(result.current.error).toBe(err5)
  })

  it('ignores settlements after unmount without throwing', async () => {
    const calls: Deferred<string>[] = []
    const { result, unmount } = renderHook(
      () =>
        useLatestMutation((_input: string) => {
          const d = createDeferred<string>()
          calls.push(d)
          return d.promise
        }),
      { wrapper: makeWrapper() },
    )

    act(() => {
      result.current.mutate('in-flight-ok')
    })
    await waitFor(() => expect(calls).toHaveLength(1))
    unmount()

    await act(async () => {
      calls[0]!.resolve('after-unmount')
      await flushMicrotasks()
    })

    const calls2: Deferred<string>[] = []
    const second = renderHook(
      () =>
        useLatestMutation((_input: string) => {
          const d = createDeferred<string>()
          calls2.push(d)
          return d.promise
        }),
      { wrapper: makeWrapper() },
    )
    act(() => {
      second.result.current.mutate('in-flight-err')
    })
    await waitFor(() => expect(calls2).toHaveLength(1))
    second.unmount()

    await act(async () => {
      calls2[0]!.reject(new Error('after-unmount-err'))
      await flushMicrotasks()
    })

    expect(calls).toHaveLength(1)
    expect(calls2).toHaveLength(1)
  })
})
