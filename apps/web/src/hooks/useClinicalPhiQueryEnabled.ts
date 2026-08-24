import { useClinicalPracticeOptional } from '@/hooks/clinicalPracticeContext'
import { isCustomerClinicalPath } from '@/lib/clinicalRoutes'

/**
 * Whether portfolio clinical PHI queries may run.
 * Practice-hat / operator-admin / non-clinical: true.
 * Portfolio on Clinical Review / Bullseye: only when a reachable practice is selected.
 */
export function useClinicalPhiQueryEnabled(): boolean {
  const clinical = useClinicalPracticeOptional()
  // Outside provider (tests, auth pages): do not block.
  if (clinical == null) return true
  return clinical.phiQueriesEnabled
}

export function useClinicalPracticeKey(): string | null {
  const clinical = useClinicalPracticeOptional()
  if (clinical == null) return null
  if (!clinical.needsPracticeGate) return null
  return clinical.practiceSlug
}

export { isCustomerClinicalPath }
