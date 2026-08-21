import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type {
  CreateUserOrgMembershipRequest,
  PatchUserOrgMembershipRequest,
  SetUserHomeOrgRequest,
} from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'

export function useUserMemberships(userSlug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['user-memberships', userSlug, { xOrgContext: xOrgContext ?? null }],
    enabled: userSlug != null && userSlug.length > 0,
    queryFn: () => client.users.listMemberships(userSlug!, xOrgContext),
  })
}

/** Orgs on an active auth domain for this email (same source as invites). */
export function useInviteEligibleOrgs(email: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const normalized = email?.trim().toLowerCase() ?? ''
  return useQuery({
    queryKey: ['invite-eligible-orgs', normalized, xOrgContext ?? null],
    enabled: normalized.includes('@'),
    queryFn: () => client.users.inviteEligibleOrgs(normalized, xOrgContext),
  })
}

/**
 * Whether another hat can be added for this email given current active memberships.
 * Eligible orgs come from the user's email domain co-tenant set.
 */
export function useCanAddUserMembership(
  email: string | undefined,
  existingOrgIds: number[],
): { canAdd: boolean; isLoading: boolean; isError: boolean } {
  const eligible = useInviteEligibleOrgs(email)
  const canAdd =
    eligible.data != null && eligible.data.orgs.some((o) => !existingOrgIds.includes(o.orgId))
  return {
    canAdd,
    isLoading: eligible.isLoading,
    isError: eligible.isError,
  }
}

/**
 * Show Memberships nav when the user can gain another hat, or already has multiple
 * active memberships to manage. Hide when a single-org email domain leaves nothing to do.
 */
export function useUserMembershipsNavVisibility(
  userSlug: string | undefined,
  email: string | undefined,
): { visible: boolean; isLoading: boolean } {
  const memberships = useUserMemberships(userSlug)
  const existingOrgIds = useMemo(
    () =>
      (memberships.data?.memberships ?? [])
        .filter((m) => m.deactivatedAt == null)
        .map((m) => m.orgId),
    [memberships.data?.memberships],
  )
  const { canAdd, isLoading: eligibleLoading } = useCanAddUserMembership(email, existingOrgIds)
  const ready = memberships.isSuccess && !eligibleLoading && (email == null || email.includes('@'))
  const multiHat = existingOrgIds.length > 1
  return {
    visible: ready && (canAdd || multiHat),
    isLoading: userSlug != null && email != null && !ready,
  }
}

export function useCreateUserMembershipMutation(userSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: CreateUserOrgMembershipRequest) =>
      client.users.createMembership(userSlug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['user-memberships', userSlug] })
      void qc.invalidateQueries({ queryKey: ['invite-eligible-orgs'] })
      void qc.invalidateQueries({ queryKey: ['user', userSlug] })
      void qc.invalidateQueries({ queryKey: ['users'] })
    },
  })
}

export function usePatchUserMembershipMutation(userSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({ orgSlug, body }: { orgSlug: string; body: PatchUserOrgMembershipRequest }) =>
      client.users.patchMembership(userSlug, orgSlug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['user-memberships', userSlug] })
      void qc.invalidateQueries({ queryKey: ['user', userSlug] })
      void qc.invalidateQueries({ queryKey: ['users'] })
    },
  })
}

export function useSetUserHomeOrgMutation(userSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: SetUserHomeOrgRequest) =>
      client.users.setHomeOrg(userSlug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['user-memberships', userSlug] })
      void qc.invalidateQueries({ queryKey: ['invite-eligible-orgs'] })
      void qc.invalidateQueries({ queryKey: ['user', userSlug] })
      void qc.invalidateQueries({ queryKey: ['users'] })
    },
  })
}

export function useDeleteUserMembershipMutation(userSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (orgSlug: string) => client.users.removeMembership(userSlug, orgSlug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['user-memberships', userSlug] })
      void qc.invalidateQueries({ queryKey: ['invite-eligible-orgs'] })
      void qc.invalidateQueries({ queryKey: ['user', userSlug] })
      void qc.invalidateQueries({ queryKey: ['users'] })
    },
  })
}
