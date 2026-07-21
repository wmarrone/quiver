import {
  deriveRelationshipCreationActions,
  type RelationshipCreationPreset,
} from '@/components/admin/orgs/relationshipCreationActions'
import { RelationshipTypesHelp } from '@/components/admin/orgs/RelationshipTypesHelp'
import { RelationshipsPanel } from '@/components/admin/orgs/RelationshipsPanel'
import { useOrg } from '@/hooks/useOrg'
import { useOrgRelationships } from '@/hooks/useOrgRelationships'
import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { OrgDetailSectionHeader } from './OrgDetailSectionHeader'
import { useOrgDetailSlug } from './orgDetailUtils'

export default function AdminOrgRelationshipsRoute() {
  const slug = useOrgDetailSlug()
  const client = useApiClient()
  const orgQuery = useOrg(slug)
  const relQuery = useOrgRelationships(orgQuery.data?.slug)
  const [relCreationPreset, setRelCreationPreset] = useState<RelationshipCreationPreset | null>(
    null,
  )
  const dirQuery = useQuery({
    queryKey: ['orgs', 'directory'],
    queryFn: () => client.orgs.list({ includeDeactivated: true }),
    staleTime: 30_000,
  })

  if (orgQuery.isLoading || slug == null) {
    return (
      <div className="w-full space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (orgQuery.isError || orgQuery.data == null) {
    return (
      <div className="w-full space-y-4 py-8">
        <p className="text-destructive text-sm" role="alert">
          Organization not found or you do not have access.
        </p>
        <Button type="button" variant="outline" asChild>
          <Link to="/admin/orgs">Back to organizations</Link>
        </Button>
      </div>
    )
  }

  const org = orgQuery.data
  const relationshipActions = deriveRelationshipCreationActions(org.type)

  return (
    <>
      <OrgDetailSectionHeader orgSlug={org.slug} orgName={org.name} section="Relationships" />

      <Card id="org-relationships" className="scroll-mt-4">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <CardTitle className="leading-none">Relationships</CardTitle>
            <RelationshipTypesHelp variant="icon" />
          </div>
          {relationshipActions.length > 0 ? (
            <div className="flex max-w-full flex-wrap justify-end gap-2">
              {relationshipActions.map((action) => (
                <Button key={action.id} type="button" onClick={() => setRelCreationPreset(action)}>
                  {action.title}
                </Button>
              ))}
            </div>
          ) : null}
        </CardHeader>
        <CardContent>
          <RelationshipsPanel
            embedded
            creationPreset={relCreationPreset}
            onCreationPresetChange={setRelCreationPreset}
            org={org}
            bundle={relQuery.data}
            orgDirectory={dirQuery.data ?? []}
            isLoading={relQuery.isLoading}
          />
        </CardContent>
      </Card>
    </>
  )
}
