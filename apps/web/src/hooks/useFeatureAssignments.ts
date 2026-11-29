import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CreateFeatureAssignmentRequest, PatchFeatureAssignmentRequest } from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useMembershipFeatureAssignments(
  userSlug: string | undefined,
  orgSlug: string | undefined,
  opts?: { enabled?: boolean; includeRevoked?: boolean },
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const includeRevoked = opts?.includeRevoked === true
  const enabled =
    (opts?.enabled ?? true) &&
    userSlug != null &&
    userSlug.length > 0 &&
    orgSlug != null &&
    orgSlug.length > 0

  return useQuery({
    queryKey: [
      'feature-assignments',
      userSlug,
      orgSlug,
      { includeRevoked, xOrgContext: xOrgContext ?? null },
    ],
    enabled,
    queryFn: () =>
      client.featureAssignments.listForMembership(
        userSlug!,
        orgSlug!,
        includeRevoked ? { includeRevoked: true } : undefined,
        xOrgContext,
      ),
  })
}

function invalidateAssignmentCaches(
  qc: ReturnType<typeof useQueryClient>,
  userSlug: string,
  orgSlug: string,
) {
  void qc.invalidateQueries({ queryKey: ['feature-assignments', userSlug, orgSlug] })
  void qc.invalidateQueries({ queryKey: ['user-access', userSlug] })
  void qc.invalidateQueries({ queryKey: ['user-access-history', userSlug] })
  void qc.invalidateQueries({ queryKey: ['org-feature-holders'] })
  void qc.invalidateQueries({ queryKey: ['featureAccess'] })
}

export function useCreateFeatureAssignmentMutation(userSlug: string, orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: CreateFeatureAssignmentRequest) =>
      client.featureAssignments.create(userSlug, orgSlug, body, xOrgContext),
    onSuccess: () => {
      invalidateAssignmentCaches(qc, userSlug, orgSlug)
    },
  })
}

export function usePatchFeatureAssignmentMutation(userSlug: string, orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({ slug, body }: { slug: string; body: PatchFeatureAssignmentRequest }) =>
      client.featureAssignments.patch(slug, body, xOrgContext),
    onSuccess: () => {
      invalidateAssignmentCaches(qc, userSlug, orgSlug)
    },
  })
}

export function useRevokeFeatureAssignmentMutation(userSlug: string, orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.featureAssignments.revoke(slug, xOrgContext),
    onSuccess: () => {
      invalidateAssignmentCaches(qc, userSlug, orgSlug)
    },
  })
}
