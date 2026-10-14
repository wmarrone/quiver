import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@quiver/api-client'
import { formatOrgNameWithEhrBinding } from '@quiver/types'
import { useApiClient } from '@/providers/ApiClientProvider'
import { noahEsConnectionQueryKey, useNoahEsConnection } from '@/hooks/useNoahEsConnection'
import { NoahEsConnectionPanel } from '@/components/admin/orgs/NoahEsConnectionPanel'
import { OrgDetailSectionHeader } from './OrgDetailSectionHeader'
import { PracticeOnlyGuard, useOrgDetailSlug } from './orgDetailUtils'
import { useOrg } from '@/hooks/useOrg'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export default function AdminOrgNoahEsRoute() {
  const slug = useOrgDetailSlug()
  const orgQuery = useOrg(slug)
  if (orgQuery.isLoading || slug == null) {
    return (
      <div className="w-full space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  return (
    <PracticeOnlyGuard>
      {(org) => (
        <>
          <OrgDetailSectionHeader
            orgSlug={org.slug}
            orgName={formatOrgNameWithEhrBinding(org)}
            section="NOAH ES"
          />
          <NoahEsConnectionRouteBody orgSlug={org.slug} />
        </>
      )}
    </PracticeOnlyGuard>
  )
}

function NoahEsConnectionRouteBody({ orgSlug }: { orgSlug: string }) {
  const client = useApiClient()
  const queryClient = useQueryClient()
  const query = useNoahEsConnection(orgSlug)
  const start = useMutation({
    mutationFn: (tenantId: string) => client.noahEs.startConnection(orgSlug, tenantId),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: noahEsConnectionQueryKey(orgSlug) })
    },
  })
  const refresh = useMutation({
    mutationFn: () => client.noahEs.refreshGrant(orgSlug),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: noahEsConnectionQueryKey(orgSlug) })
    },
  })
  const update = useMutation({
    mutationFn: () => client.noahEs.updateConnection(orgSlug),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: noahEsConnectionQueryKey(orgSlug) })
    },
  })
  const harvest = useMutation({
    mutationFn: () => client.noahEs.startHarvest(orgSlug),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: noahEsConnectionQueryKey(orgSlug) })
    },
  })
  return (
    <NoahEsConnectionPanel
      loading={query.isLoading}
      error={query.isError}
      connection={query.data}
      startError={start.isError ? startErrorMessage(start.error) : null}
      refreshError={
        refresh.isError
          ? 'Grant status could not be refreshed. The saved status is unchanged.'
          : null
      }
      updateError={
        update.isError
          ? 'The request could not be updated. The saved connection is unchanged.'
          : null
      }
      starting={start.isPending}
      refreshing={refresh.isPending}
      updating={update.isPending}
      harvesting={harvest.isPending}
      harvestError={harvest.isError ? harvestErrorMessage(harvest.error) : null}
      onHarvest={() => {
        harvest.mutate()
      }}
      onStart={(tenantId) => {
        start.mutate(tenantId)
      }}
      onRefresh={() => {
        refresh.mutate()
      }}
      onUpdate={() => {
        update.mutate()
      }}
    />
  )
}

function harvestErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) {
    return 'A harvest or another ingest is already running for this practice. Scheduled Suno harvest waits until it finishes.'
  }
  if (error instanceof ApiError && error.status === 503) {
    return 'Quiver is shutting down and is not accepting a new harvest.'
  }
  return 'The harvest could not be started.'
}

function startErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) {
      return 'Enter the tenant ID from Noah ES. It looks like a GUID.'
    }
    if (error.status === 409) {
      return 'Use the tenant ID shown on this page.'
    }
    if (error.status === 429) {
      return 'Too many connection attempts. Try again later.'
    }
    if (error.detail != null && error.detail.length > 0) {
      return error.detail
    }
  }
  return "We couldn't start the connection. Check the tenant ID and try again."
}
