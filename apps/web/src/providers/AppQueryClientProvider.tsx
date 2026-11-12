import { ApiError } from '@quiver/api-client'
import { ACTIVE_ORG_UNAVAILABLE } from '@quiver/types'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { resetAllQueries } from '@/lib/resetAppState'

function isActiveOrgUnavailable(error: unknown): boolean {
  return error instanceof ApiError && error.type === ACTIVE_ORG_UNAVAILABLE
}

function recover(qc: QueryClient, gate: { suppressed: boolean }): void {
  if (gate.suppressed) return
  gate.suppressed = true
  const sessions = qc
    .getQueryCache()
    .findAll({ queryKey: ['session'] })
    .flatMap((query) => {
      const queryFn = query.options.queryFn
      return typeof queryFn === 'function' ? [{ queryKey: query.queryKey, queryFn }] : []
    })
  void (async () => {
    await resetAllQueries(qc)
    await Promise.all(
      sessions.map((session) =>
        qc.prefetchQuery({ queryKey: session.queryKey, queryFn: session.queryFn }),
      ),
    )
  })()
}

export function AppQueryClientProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => {
    const gate = { suppressed: false }
    const qc = new QueryClient({
      queryCache: new QueryCache({
        onError: (error) => {
          if (isActiveOrgUnavailable(error)) recover(qc, gate)
        },
        onSuccess: (_data, query) => {
          const key = query.queryKey
          if (Array.isArray(key) && key[0] !== 'session') gate.suppressed = false
        },
      }),
      mutationCache: new MutationCache({
        onError: (error) => {
          if (isActiveOrgUnavailable(error)) recover(qc, gate)
        },
      }),
      defaultOptions: {
        queries: {
          retry: (failureCount, error) => {
            if (isActiveOrgUnavailable(error)) return false
            return failureCount < 1
          },
          refetchOnWindowFocus: false,
        },
      },
    })
    return qc
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
