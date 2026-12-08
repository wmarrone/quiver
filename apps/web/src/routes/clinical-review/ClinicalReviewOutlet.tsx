import { ClinicalPracticeGate } from '@/components/clinical/ClinicalPracticeGate'
import { useClinicalPracticeOptional } from '@/hooks/clinicalPracticeContext'
import { useNoahDeletedGranted } from '@/hooks/useNoahDeleted'
import { useSessionQuery } from '@/hooks/useSession'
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

function practiceSearch(practiceSlug: string | null | undefined): string {
  if (practiceSlug == null || practiceSlug.length === 0) return ''
  return `?practice=${encodeURIComponent(practiceSlug)}`
}

export function ClinicalReviewOutlet() {
  const basePath = useClinicalReviewBasePath()
  const clinical = useClinicalPracticeOptional()
  const deletedGranted = useNoahDeletedGranted()
  const sessionQuery = useSessionQuery()
  const intakeViewEnabled = sessionQuery.data?.patientIntakeViewEnabled === true
  // Preserve practice on tab nav so Clinical ↔ tabs keep the same portfolio practice.
  const search = basePath === '/clinical-review' ? practiceSearch(clinical?.practiceSlug) : ''

  return (
    <ClinicalPracticeGate>
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <nav className="flex flex-wrap gap-2" aria-label="Clinical data review sections">
          <NavLink to={`${basePath}${search}`} end className={({ isActive }) => tabClass(isActive)}>
            Patients
          </NavLink>
          <NavLink
            to={`${basePath}/noah${search}`}
            className={({ isActive }) => tabClass(isActive)}
          >
            Noah
          </NavLink>
          <NavLink
            to={`${basePath}/appointments${search}`}
            className={({ isActive }) => tabClass(isActive)}
          >
            Appointments
          </NavLink>
          <NavLink
            to={`${basePath}/invoices${search}`}
            className={({ isActive }) => tabClass(isActive)}
          >
            Invoices
          </NavLink>
          <NavLink
            to={`${basePath}/line-items${search}`}
            className={({ isActive }) => tabClass(isActive)}
          >
            Line items
          </NavLink>
          <NavLink
            to={`${basePath}/payments${search}`}
            className={({ isActive }) => tabClass(isActive)}
          >
            Payments
          </NavLink>
          {deletedGranted ? (
            <NavLink
              to={`${basePath}/deleted-in-noah${search}`}
              className={({ isActive }) => tabClass(isActive)}
            >
              Deleted in Noah
            </NavLink>
          ) : null}
          {intakeViewEnabled ? (
            <NavLink
              to={`${basePath}/unmatched-intake${search}`}
              className={({ isActive }) => tabClass(isActive)}
            >
              Unmatched intake
            </NavLink>
          ) : null}
        </nav>
        <Outlet />
      </div>
    </ClinicalPracticeGate>
  )
}
