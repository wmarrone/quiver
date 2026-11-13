import type { QueryClient } from '@tanstack/react-query'
import { clearClinicalPracticeOnSessionTeardown } from '@/hooks/clinicalPracticeContext'
import { clearAllClinicalPracticeStorage } from '@/lib/clinicalPracticeStorage'
import { resetAllQueries } from '@/lib/resetAppState'

/** Set before a recovery navigation. A second 403 in the reloaded document does not navigate again. */
export const ACTIVE_ORG_RECOVERY_KEY = 'quiver.activeOrgRecovery'

/**
 * Shared teardown for a user-initiated org switch and for a revoked hat.
 * Clears the clinical last-practice slug, drops cached tenant data, and
 * hard-navigates so the shell remounts. A cold load has no cached user slug,
 * so every clinical key in the tab is cleared.
 */
export async function abandonActiveOrg(
  qc: QueryClient,
  userSlug: string | null | undefined,
  options?: { navigate?: boolean },
): Promise<void> {
  if (userSlug == null || userSlug.length === 0) {
    clearAllClinicalPracticeStorage()
  } else {
    clearClinicalPracticeOnSessionTeardown(userSlug)
  }
  await resetAllQueries(qc)
  if (options?.navigate !== false) {
    window.location.assign('/')
  }
}
