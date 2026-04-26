import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const testApiBase = 'http://127.0.0.1:17171'

export function renderWithProviders(
  ui: ReactElement,
  opts?: { initialEntries?: string[]; path?: string },
) {
  const initialEntries = opts?.initialEntries ?? ['/admin/orgs']
  /** Route pattern for the single `Route` wrapping `ui` (e.g. `/users`, `/admin/orgs/:slug/users`). */
  const path = opts?.path ?? '/admin/orgs'
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={initialEntries}>
            <Routes>
              <Route path={path} element={children} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>
    )
  }
  return render(ui, { wrapper: Wrapper })
}

export { testApiBase }
