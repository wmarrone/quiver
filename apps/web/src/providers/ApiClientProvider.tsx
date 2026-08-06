import { ApiClient } from '@quiver/api-client'
import { createContext, useContext, useMemo, type ReactNode } from 'react'

const ApiClientContext = createContext<ApiClient | null>(null)

export function ApiClientProvider({ baseUrl, children }: { baseUrl: string; children: ReactNode }) {
  const client = useMemo(
    () =>
      new ApiClient({
        baseUrl,
        // jsdom + MSW reject cross-realm AbortSignals; disable default timeout in tests.
        ...(import.meta.env.MODE === 'test' ? { defaultTimeoutMs: 0 } : {}),
      }),
    [baseUrl],
  )
  return <ApiClientContext.Provider value={client}>{children}</ApiClientContext.Provider>
}

export function useApiClient(): ApiClient {
  const c = useContext(ApiClientContext)
  if (c == null) {
    throw new Error('useApiClient must be used within ApiClientProvider')
  }
  return c
}
