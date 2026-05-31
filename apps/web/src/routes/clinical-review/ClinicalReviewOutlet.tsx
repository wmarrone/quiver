import { NavLink, Outlet, useLocation } from 'react-router-dom'

function useClinicalReviewBasePath(): string {
  const { pathname } = useLocation()
  const adminMatch = pathname.match(/^(\/admin\/orgs\/[^/]+\/clinical-review)/)
  if (adminMatch != null) return adminMatch[1]!
  return '/clinical-review'
}

function tabClass(isActive: boolean): string {
  return [
    'inline-flex items-center rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
    isActive
      ? 'bg-primary text-primary-foreground'
      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
  ].join(' ')
}

export function ClinicalReviewOutlet() {
  const basePath = useClinicalReviewBasePath()

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <nav className="flex flex-wrap gap-2" aria-label="Clinical data review sections">
        <NavLink to={basePath} end className={({ isActive }) => tabClass(isActive)}>
          Patients
        </NavLink>
        <NavLink to={`${basePath}/invoices`} className={({ isActive }) => tabClass(isActive)}>
          Invoices
        </NavLink>
        <NavLink to={`${basePath}/line-items`} className={({ isActive }) => tabClass(isActive)}>
          Line items
        </NavLink>
        <NavLink to={`${basePath}/payments`} className={({ isActive }) => tabClass(isActive)}>
          Payments
        </NavLink>
      </nav>
      <Outlet />
    </div>
  )
}
