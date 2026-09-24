import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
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
  const [mintedUrl, setMintedUrl] = useState<string | null>(null)
  const mint = useMutation({
    mutationFn: () => client.noahEs.mintApprovalLink(orgSlug),
    onSuccess: async (data) => {
      setMintedUrl(data.url)
      await queryClient.invalidateQueries({ queryKey: noahEsConnectionQueryKey(orgSlug) })
    },
  })
  const refresh = useMutation({
    mutationFn: () => client.noahEs.refreshGrant(orgSlug),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: noahEsConnectionQueryKey(orgSlug) })
    },
  })
  return (
    <NoahEsConnectionPanel
      loading={query.isLoading}
      error={query.isError}
      connection={query.data}
      mintedUrl={mintedUrl}
      mintError={mint.isError ? 'The approval link could not be minted.' : null}
      refreshError={
        refresh.isError
          ? 'Grant status could not be refreshed. The saved status is unchanged.'
          : null
      }
      minting={mint.isPending}
      refreshing={refresh.isPending}
      onMint={() => {
        mint.mutate()
      }}
      onRefresh={() => {
        refresh.mutate()
      }}
    />
  )
}
