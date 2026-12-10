import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import {
  clearClinicalPracticeStorageForUser,
  readClinicalPracticeSlug,
  writeClinicalPracticeSlug,
} from '@/lib/clinicalPracticeStorage'
import { isCustomerClinicalPath } from '@/lib/clinicalRoutes'
import { resetAllQueries } from '@/lib/resetAppState'
import { useSessionQuery } from '@/hooks/useSession'
import type { OpsScopePractice } from '@quiver/types'
import { isPracticeOrgTypeCode } from '@quiver/types'
import { useQueryClient } from '@tanstack/react-query'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'

export type ClinicalPracticeContextValue = {
  /** Session hat has resolved (success or error). */
  hatKnown: boolean
  /** Hat is a practice org — no portfolio gate; PHI queries use home org. */
  needsPracticeGate: boolean
  /** Reachable practices for the portfolio hat (ops-scope). */
  practices: OpsScopePractice[]
  practicesLoading: boolean
  practicesError: boolean
  retryPractices: () => void
  /**
   * True when `?practice=` explicitly requests a practice outside the user's
   * reachable ops-scope set; prevents silent fallback and PHI queries.
   */
  requestedPracticeUnavailable: boolean
  /**
   * Selected reachable practice slug when `needsPracticeGate`, else null.
   * Only this value is eligible for X-Org-Context on customer clinical routes.
   */
  practiceSlug: string | null
  setPracticeSlug: (slug: string | null) => void
  /**
   * When on a customer clinical route with a portfolio hat and a reachable practice
   * selected — the slug to send as X-Org-Context. Otherwise null.
   */
  customerClinicalXOrg: string | null
  /** Portfolio clinical PHI hooks: false until a reachable practice is selected. */
  phiQueriesEnabled: boolean
}

const ClinicalPracticeContext = createContext<ClinicalPracticeContextValue | null>(null)

function resolveReachableSlug(
  candidate: string | null | undefined,
  practices: OpsScopePractice[],
): string | null {
  if (candidate == null || candidate.trim().length === 0) return null
  const slug = candidate.trim()
  return practices.some((p) => p.orgSlug === slug) ? slug : null
}

export function ClinicalPracticeProvider({ children }: { children: ReactNode }) {
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const qc = useQueryClient()
  // Admin-only session (useSessionQuery) — never clinical X-Org-Context.
  const homeSession = useSessionQuery()
  const principal = homeSession.data?.principal
  // Always from the hat — never from clinical X-Org-Context (would collapse the portfolio list).
  const opsScope = useOpsScopePracticesQuery(principal != null, true)

  const needsPracticeGate = principal != null && !isPracticeOrgTypeCode(principal.orgType)

  const practices = opsScope.data?.practices ?? []
  const hatKnown = !homeSession.isLoading
  const practicesLoading = opsScope.isLoading || homeSession.isLoading
  const practicesError = opsScope.isError
  const refetchOpsScope = opsScope.refetch
  const retryPractices = useCallback(() => {
    void refetchOpsScope()
  }, [refetchOpsScope])

  const urlPractice = searchParams.get('practice')
  const rawUrlPractice =
    urlPractice != null && urlPractice.trim().length > 0 ? urlPractice.trim() : null
  const storedPractice =
    principal != null ? readClinicalPracticeSlug(principal.slug, principal.orgSlug) : null

  const [selectedSlug, setSelectedSlug] = useState<string | null>(null)

  const requestedPracticeUnavailable =
    needsPracticeGate &&
    !practicesLoading &&
    !practicesError &&
    rawUrlPractice != null &&
    resolveReachableSlug(rawUrlPractice, practices) == null &&
    selectedSlug == null

  // Reconcile URL / storage against the current reachable set whenever scope loads.
  useEffect(() => {
    // Do not clear selection while session/ops-scope are refetching (e.g. after
    // resetAllQueries on practice change) — principal is briefly null then.
    if (principal == null || practicesLoading || practicesError) return
    if (!needsPracticeGate) {
      setSelectedSlug(null)
      return
    }
    if (practices.length === 0) {
      if (selectedSlug != null) {
        setSelectedSlug(null)
        void resetAllQueries(qc)
      }
      return
    }
    // Keep an in-memory selection that is still reachable. Otherwise a stale
    // `?practice=` (URL not updated yet) would overwrite setPracticeSlug after
    // resetAllQueries reloads ops-scope.
    if (resolveReachableSlug(selectedSlug, practices) != null) {
      writeClinicalPracticeSlug(principal.slug, principal.orgSlug, selectedSlug!)
      return
    }
    const fromUrl = resolveReachableSlug(rawUrlPractice, practices)
    const only = practices.length === 1 ? practices[0]!.orgSlug : null
    const fromStore = resolveReachableSlug(storedPractice, practices)
    // An explicit `?practice=` that is outside the reachable set never falls back
    // to stored or sole practice — fail closed with Practice unavailable.
    const next = rawUrlPractice != null ? fromUrl : (only ?? fromStore)
    const prev = selectedSlug
    setSelectedSlug(next)
    if (next != null) {
      writeClinicalPracticeSlug(principal.slug, principal.orgSlug, next)
    }
    // First bind (null → slug) has no PHI on screen. Switching away from a
    // previously selected practice must wipe React Query (key-only is not enough).
    if (prev != null && prev !== next) {
      void resetAllQueries(qc)
    }
  }, [
    principal,
    practicesLoading,
    practicesError,
    needsPracticeGate,
    practices,
    rawUrlPractice,
    storedPractice,
    selectedSlug,
    qc,
  ])

  // Keep ?practice= in sync on customer clinical routes (sidebar nav drops query otherwise).
  useEffect(() => {
    if (
      !needsPracticeGate ||
      !isCustomerClinicalPath(location.pathname) ||
      practicesLoading ||
      practicesError ||
      requestedPracticeUnavailable
    ) {
      return
    }
    const current = searchParams.get('practice')
    if (selectedSlug == null) {
      // Do not strip a reachable ?practice= on the render where ops-scope just settled
      // before the reconciliation effect binds selectedSlug.
      if (current != null && resolveReachableSlug(current, practices) == null) {
        const next = new URLSearchParams(searchParams)
        next.delete('practice')
        setSearchParams(next, { replace: true })
      }
      return
    }
    if (current !== selectedSlug) {
      const next = new URLSearchParams(searchParams)
      next.set('practice', selectedSlug)
      setSearchParams(next, { replace: true })
    }
  }, [
    needsPracticeGate,
    location.pathname,
    practicesLoading,
    practicesError,
    requestedPracticeUnavailable,
    practices,
    selectedSlug,
    searchParams,
    setSearchParams,
  ])

  const setPracticeSlug = useCallback(
    (slug: string | null) => {
      if (principal == null) return
      const next = needsPracticeGate ? resolveReachableSlug(slug, practices) : null
      const prev = selectedSlug
      setSelectedSlug(next)
      if (next != null) {
        writeClinicalPracticeSlug(principal.slug, principal.orgSlug, next)
      }
      if (isCustomerClinicalPath(location.pathname)) {
        const cur = searchParams.get('practice')
        if (next == null && cur != null) {
          const params = new URLSearchParams(searchParams)
          params.delete('practice')
          setSearchParams(params, { replace: true })
        } else if (next != null && cur !== next) {
          const params = new URLSearchParams(searchParams)
          params.set('practice', next)
          setSearchParams(params, { replace: true })
        }
      }
      if (prev !== next) {
        void resetAllQueries(qc)
      }
    },
    [
      principal,
      needsPracticeGate,
      practices,
      selectedSlug,
      qc,
      location.pathname,
      searchParams,
      setSearchParams,
    ],
  )

  const onCustomerClinical = isCustomerClinicalPath(location.pathname)
  const customerClinicalXOrg =
    needsPracticeGate && onCustomerClinical && selectedSlug != null ? selectedSlug : null

  // Portfolio clinical routes: enable only after scope is known and a reachable
  // practice is selected. While session/ops-scope load, keep PHI queries off so
  // we never fire against the Network hat (needsPracticeGate is false until
  // principal arrives).
  const phiEnabled = !onCustomerClinical
    ? true
    : principal == null || practicesLoading || practicesError
      ? false
      : !needsPracticeGate
        ? true
        : selectedSlug != null

  const value = useMemo<ClinicalPracticeContextValue>(
    () => ({
      hatKnown,
      needsPracticeGate,
      practices,
      practicesLoading,
      practicesError,
      retryPractices,
      requestedPracticeUnavailable,
      practiceSlug: needsPracticeGate ? selectedSlug : null,
      setPracticeSlug,
      customerClinicalXOrg,
      phiQueriesEnabled: phiEnabled,
    }),
    [
      hatKnown,
      needsPracticeGate,
      practices,
      practicesLoading,
      practicesError,
      retryPractices,
      requestedPracticeUnavailable,
      selectedSlug,
      setPracticeSlug,
      customerClinicalXOrg,
      phiEnabled,
    ],
  )

  return (
    <ClinicalPracticeContext.Provider value={value}>{children}</ClinicalPracticeContext.Provider>
  )
}

export function useClinicalPractice(): ClinicalPracticeContextValue {
  const ctx = useContext(ClinicalPracticeContext)
  if (ctx == null) {
    throw new Error('useClinicalPractice must be used within ClinicalPracticeProvider')
  }
  return ctx
}

/** Safe outside the provider (e.g. useOrgContext before shell mounts). */
export function useClinicalPracticeOptional(): ClinicalPracticeContextValue | null {
  return useContext(ClinicalPracticeContext)
}

export function clearClinicalPracticeOnSessionTeardown(userSlug: string | null | undefined): void {
  if (userSlug == null || userSlug.length === 0) return
  clearClinicalPracticeStorageForUser(userSlug)
}
