import { useApiClient } from '@/providers/ApiClientProvider'
import type { ProposeIntakeAssignmentRequest, UpsertIntakeAssignmentRequest } from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function orgIntakeAssignmentKey(orgSlug: string): readonly unknown[] {
  return ['admin', 'orgs', orgSlug, 'intake-assignment']
}

export function useOrgIntakeAssignment(orgSlug: string) {
  const client = useApiClient()
  return useQuery({
    queryKey: orgIntakeAssignmentKey(orgSlug),
    queryFn: ({ signal }) => client.intakeAssignments.get(orgSlug, { signal }),
    enabled: orgSlug.length > 0,
  })
}

export function useProposeOrgIntakeAssignment(orgSlug: string) {
  const client = useApiClient()
  return useMutation({
    mutationFn: (body: ProposeIntakeAssignmentRequest) =>
      client.intakeAssignments.propose(orgSlug, body),
  })
}

export function useUpsertOrgIntakeAssignment(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: UpsertIntakeAssignmentRequest) =>
      client.intakeAssignments.upsert(orgSlug, body),
    onSuccess: (data) => {
      qc.setQueryData(orgIntakeAssignmentKey(orgSlug), data)
    },
  })
}

export function useDeactivateOrgIntakeAssignment(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => client.intakeAssignments.deactivate(orgSlug),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: orgIntakeAssignmentKey(orgSlug) })
    },
  })
}
