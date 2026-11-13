import { ApiError } from '@quiver/api-client'
import { ACTIVE_ORG_UNAVAILABLE } from '@quiver/types'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { abandonActiveOrg, ACTIVE_ORG_RECOVERY_KEY } from '@/lib/abandonActiveOrg'

function isActiveOrgUnavailable(error: unknown): boolean {
  return error instanceof ApiError && error.type === ACTIVE_ORG_UNAVAILABLE
}

function sessionUserSlug(qc: QueryClient): string | undefined {
  for (const query of qc.getQueryCache().findAll({ queryKey: ['session'] })) {
    const data = query.state.data as { principal?: { slug?: string } } | undefined
    const slug = data?.principal?.slug
    if (typeof slug === 'string' && slug.length > 0) return slug
  }
  return undefined
}

function recover(qc: QueryClient, gate: { suppressed: boolean }): void {
  if (gate.suppressed) return
  gate.suppressed = true
  const userSlug = sessionUserSlug(qc)
  void (async () => {
    let repeat = false
    try {
      repeat = sessionStorage.getItem(ACTIVE_ORG_RECOVERY_KEY) === '1'
      if (!repeat) sessionStorage.setItem(ACTIVE_ORG_RECOVERY_KEY, '1')
    } catch {
      repeat = false
    }
    await abandonActiveOrg(qc, userSlug, { navigate: !repeat })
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
          if (Array.isArray(key) && key[0] === 'session') {
            try {
              sessionStorage.removeItem(ACTIVE_ORG_RECOVERY_KEY)
            } catch {
              // The next refusal may navigate once. A missing store is not a loop.
            }
          }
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
