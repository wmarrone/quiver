import { AdminLayout } from '@/components/admin/AdminLayout'
import { getApiBaseUrl } from '@/lib/env'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { AppQueryClientProvider } from '@/providers/AppQueryClientProvider'
import { AdminGate } from '@/routes/admin/AdminGate'
import AdminAuthDomainDetailRoute from '@/routes/admin/auth-domains/[slug]'
import AdminAuthDomainsListRoute from '@/routes/admin/auth-domains/index'
import AdminOrgDetailRoute from '@/routes/admin/orgs/[slug]'
import AdminOrgsListRoute from '@/routes/admin/orgs/index'
import AdminOrgNewRoute from '@/routes/admin/orgs/new'
import { UsersPlaceholderRoute } from '@/routes/admin/UsersPlaceholderRoute'
import { AuthInitiatePage } from '@/routes/auth/AuthInitiatePage'
import { ProtectedRoute } from '@/routes/ProtectedRoute'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Toaster } from 'sonner'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'

function HomeRoute() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-8">
      <div className="flex flex-col items-center gap-2 text-center">
        <h1 className="text-foreground text-3xl font-bold tracking-tight">Quiver</h1>
        <p className="text-muted-foreground text-sm">Platform administration and operator tools.</p>
      </div>
      <Button asChild>
        <Link to="/admin/orgs">Platform admin</Link>
      </Button>
    </div>
  )
}

export default function App() {
  const baseUrl = getApiBaseUrl()

  return (
    <BrowserRouter>
      <ApiClientProvider baseUrl={baseUrl}>
        <AppQueryClientProvider>
          <Routes>
            <Route path="/auth/initiate" element={<AuthInitiatePage />} />
            <Route path="/" element={<HomeRoute />} />
            <Route element={<ProtectedRoute />}>
              <Route path="/admin" element={<AdminLayout />}>
                <Route element={<AdminGate />}>
                  <Route index element={<Navigate to="orgs" replace />} />
                  <Route path="orgs" element={<AdminOrgsListRoute />} />
                  <Route path="orgs/new" element={<AdminOrgNewRoute />} />
                  <Route path="orgs/:slug" element={<AdminOrgDetailRoute />} />
                  <Route path="auth-domains" element={<AdminAuthDomainsListRoute />} />
                  <Route path="auth-domains/:slug" element={<AdminAuthDomainDetailRoute />} />
                  <Route path="users" element={<UsersPlaceholderRoute />} />
                </Route>
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <Toaster richColors closeButton />
        </AppQueryClientProvider>
      </ApiClientProvider>
    </BrowserRouter>
  )
}
