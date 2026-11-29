import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type {
  CreateVcpPlanFromBreakoutRequest,
  CreateVcpPlanGroupRequest,
  CreateVcpPlanRequest,
  CreateVcpPlanUnitRequest,
  PatchVcpPlanGroupRequest,
  PatchVcpPlanRequest,
  PatchVcpPlanUnitRequest,
  RefreshVcpPlanFromActualsRequest,
  SetVcpPlanStatusRequest,
  VcpPlanStatus,
} from '@quiver/types'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function vcpPlansQueryKey(xOrgContext: string | undefined, status?: VcpPlanStatus) {
  return ['vcp', 'plans', xOrgContext, status ?? null] as const
}

export function vcpPlanDetailQueryKey(xOrgContext: string | undefined, slug: string) {
  return ['vcp', 'plans', 'detail', xOrgContext, slug] as const
}

export function vcpPlanRevisionQueryKey(
  xOrgContext: string | undefined,
  slug: string,
  revisionNumber: number | null,
) {
  return ['vcp', 'plans', 'revision', xOrgContext, slug, revisionNumber] as const
}

export function vcpPlanProjectQueryKey(
  xOrgContext: string | undefined,
  slug: string,
  updatedAt?: string,
  months?: 12 | 24 | 36 | 60,
) {
  return ['vcp', 'plans', 'project', xOrgContext, slug, updatedAt ?? null, months ?? null] as const
}

export function useVcpPlannerBindTargets() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['vcp', 'planner', 'bind-targets', xOrgContext ?? null] as const,
    queryFn: () => client.vcp.getPlannerBindTargets(xOrgContext),
  })
}

export function useVcpPlansQuery(status?: VcpPlanStatus) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: vcpPlansQueryKey(xOrgContext, status),
    queryFn: () => client.vcp.listPlans(status != null ? { status } : undefined, xOrgContext),
  })
}

export function useVcpPlanDetailQuery(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: vcpPlanDetailQueryKey(xOrgContext, slug ?? ''),
    queryFn: () => client.vcp.getPlan(slug!, xOrgContext),
    enabled: slug != null && slug.length > 0,
  })
}

/** Auto-refreshes whenever plan `updatedAt` or selected horizon changes. */
export function useVcpPlanProjectQuery(
  slug: string | undefined,
  opts?: {
    updatedAt?: string
    unitCount?: number
    months?: 12 | 24 | 36 | 60
    enabled?: boolean
  },
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const unitCount = opts?.unitCount ?? 0
  const months = opts?.months
  return useQuery({
    queryKey: vcpPlanProjectQueryKey(xOrgContext, slug ?? '', opts?.updatedAt, months),
    queryFn: () =>
      client.vcp.projectPlan(slug!, months != null ? { months } : undefined, xOrgContext),
    enabled: (opts?.enabled ?? true) && slug != null && slug.length > 0 && unitCount > 0,
    placeholderData: keepPreviousData,
  })
}

export function useVcpPlanRevisionQuery(
  slug: string | undefined,
  revisionNumber: number | null | undefined,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: vcpPlanRevisionQueryKey(xOrgContext, slug ?? '', revisionNumber ?? null),
    queryFn: () => client.vcp.getPlanRevision(slug!, revisionNumber!, xOrgContext),
    enabled: slug != null && slug.length > 0 && revisionNumber != null && revisionNumber > 0,
  })
}

export function useVcpPlanMutations(slug?: string) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const qc = useQueryClient()

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['vcp', 'plans'] })
    if (slug != null) {
      await qc.invalidateQueries({ queryKey: vcpPlanDetailQueryKey(xOrgContext, slug) })
    }
  }

  return {
    createPlan: useMutation({
      mutationFn: (body: CreateVcpPlanRequest) => client.vcp.createPlan(body, xOrgContext),
      onSuccess: invalidate,
    }),
    createPlanFromBreakout: useMutation({
      mutationFn: (body: CreateVcpPlanFromBreakoutRequest) =>
        client.vcp.createPlanFromBreakout(body, xOrgContext),
      onSuccess: invalidate,
    }),
    patchPlan: useMutation({
      mutationFn: (body: PatchVcpPlanRequest) => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.patchPlan(slug, body, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    setStatus: useMutation({
      mutationFn: (body: SetVcpPlanStatusRequest) => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.setPlanStatus(slug, body, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    deletePlan: useMutation({
      mutationFn: () => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.deletePlan(slug, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    createGroup: useMutation({
      mutationFn: (body: CreateVcpPlanGroupRequest) => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.createPlanGroup(slug, body, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    patchGroup: useMutation({
      mutationFn: ({ groupSlug, body }: { groupSlug: string; body: PatchVcpPlanGroupRequest }) => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.patchPlanGroup(slug, groupSlug, body, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    deleteGroup: useMutation({
      mutationFn: (groupSlug: string) => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.deletePlanGroup(slug, groupSlug, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    createUnit: useMutation({
      mutationFn: (body: CreateVcpPlanUnitRequest) => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.createPlanUnit(slug, body, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    patchUnit: useMutation({
      mutationFn: ({ unitSlug, body }: { unitSlug: string; body: PatchVcpPlanUnitRequest }) => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.patchPlanUnit(slug, unitSlug, body, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    deleteUnit: useMutation({
      mutationFn: (unitSlug: string) => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.deletePlanUnit(slug, unitSlug, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    startRevision: useMutation({
      mutationFn: () => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.startPlanRevision(slug, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    discardDraftRevision: useMutation({
      mutationFn: () => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.discardPlanDraftRevision(slug, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    publishRevision: useMutation({
      mutationFn: () => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.publishPlanRevision(slug, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    refreshFromActuals: useMutation({
      mutationFn: (body: RefreshVcpPlanFromActualsRequest) => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.refreshPlanFromActuals(slug, body, xOrgContext)
      },
      onSuccess: invalidate,
    }),
    project: useMutation({
      mutationFn: (months?: 12 | 24 | 36 | 60) => {
        if (slug == null) throw new Error('slug required')
        return client.vcp.projectPlan(slug, months != null ? { months } : undefined, xOrgContext)
      },
    }),
  }
}
