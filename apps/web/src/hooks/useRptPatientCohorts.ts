import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { RecomputeRptPatientCohortsRequest } from '@quiver/types'
import type { RptPatientCohortStatusQuery } from '@quiver/types'
import type { PatientCohortRecomputeStatus } from '@quiver/types'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

export const COHORT_RECOMPUTE_PENDING_POLL_MS = 30_000
export const COHORT_RECOMPUTE_RUNNING_POLL_MS = 2_000

export const COHORT_RECOMPUTE_QUEUED =
  'Recompute queued. It starts on the next background pass (about 45 minutes).'
export const COHORT_RECOMPUTE_RUNNING = 'Recompute running.'
export const COHORT_RECOMPUTE_FAILED = 'Patient cohort recompute failed.'
export const COHORT_RECOMPUTE_CONFLICT = 'A recompute is already running for this org.'

export type CohortRecomputeTerminal = 'succeeded' | 'failed' | 'interrupted' | 'stopped'

export type CohortRecomputePhase =
  | 'idle'
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'interrupted'

function waitWhile(ms: number, stopped: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const started = Date.now()
    const tick = () => {
      if (stopped() || Date.now() - started >= ms) {
        resolve()
        return
      }
      setTimeout(tick, Math.min(100, ms - (Date.now() - started)))
    }
    setTimeout(tick, Math.min(100, ms))
  })
}

export function useRptPatientCohortRebuildRangeQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['rpt', 'patient-cohorts', 'rebuild-range', xOrgContext ?? null],
    queryFn: () => client.rpt.getPatientCohortRebuildRange(xOrgContext),
  })
}

export function useRptPatientCohortStatusQuery(
  query: RptPatientCohortStatusQuery,
  options?: { enabled?: boolean },
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const enabled =
    (options?.enabled ?? true) && /^\d{4}-\d{2}$/.test(query.from) && /^\d{4}-\d{2}$/.test(query.to)
  return useQuery({
    queryKey: ['rpt', 'patient-cohorts', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.rpt.listPatientCohortStatus(query, xOrgContext),
    enabled,
  })
}

/**
 * POST does not invalidate. The poll invalidates only after derived status succeeded.
 * Unmount aborts the poll and returns `stopped` so the caller skips the failure toast.
 */
export function useRecomputeRptPatientCohortsMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  const [busy, setBusy] = useState(false)
  const [phase, setPhase] = useState<CohortRecomputePhase>('idle')
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  async function run(
    body: RecomputeRptPatientCohortsRequest = {},
    onPhase?: (phase: 'pending' | 'running') => void,
  ): Promise<CohortRecomputeTerminal> {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const stopped = () => controller.signal.aborted
    setBusy(true)
    try {
      const accepted = await client.rpt.recomputePatientCohorts(body, xOrgContext)
      if (stopped()) return 'stopped'
      setPhase('pending')
      onPhase?.('pending')
      for (;;) {
        if (stopped()) return 'stopped'
        const status: PatientCohortRecomputeStatus = await client.rpt.getPatientCohortRecompute(
          accepted.slug,
          xOrgContext,
        )
        if (stopped()) return 'stopped'
        if (status.status === 'pending' || status.status === 'running') {
          setPhase(status.status)
          onPhase?.(status.status)
          const delay =
            status.status === 'pending'
              ? COHORT_RECOMPUTE_PENDING_POLL_MS
              : COHORT_RECOMPUTE_RUNNING_POLL_MS
          await waitWhile(delay, stopped)
          continue
        }
        if (status.status === 'succeeded') {
          setPhase('succeeded')
          await qc.invalidateQueries({ queryKey: ['rpt', 'patient-cohorts'] })
          await qc.invalidateQueries({ queryKey: ['vcp', 'planner', 'actuals'] })
          return 'succeeded'
        }
        const terminal = status.status === 'interrupted' ? 'interrupted' : 'failed'
        setPhase(terminal)
        return terminal
      }
    } finally {
      if (abortRef.current === controller) setBusy(false)
    }
  }

  return { run, busy, isPending: busy, phase }
}
