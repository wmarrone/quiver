import { AddRelationshipDialog } from '@/components/admin/orgs/AddRelationshipDialog'
import { OrgChildCreateButtons } from '@/components/admin/orgs/OrgChildCreateButtons'
import { OrgCreateFromParentDialog } from '@/components/admin/orgs/OrgCreateFromParentDialog'
import { OrgOverviewPanel } from '@/components/admin/orgs/OrgOverviewPanel'
import { OrgOwnershipEmptyState } from '@/components/admin/orgs/OrgOwnershipEmptyState'
import { setParentAction } from '@/components/admin/orgs/childCreation'
import type { RelationshipCreationPreset } from '@/components/admin/orgs/relationshipCreationActions'
import { useOrg } from '@/hooks/useOrg'
import { useOrgRelationships } from '@/hooks/useOrgRelationships'
import { useApiClient } from '@/providers/ApiClientProvider'
import { formatOrgNameWithEhrBinding, type OrgCreationScenarioId } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { OrgDetailSectionHeader } from './OrgDetailSectionHeader'

export default function AdminOrgOverviewRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : undefined
  const client = useApiClient()
  const navigate = useNavigate()
  const orgQuery = useOrg(slug)
  const relQuery = useOrgRelationships(orgQuery.data?.slug)
  const dirQuery = useQuery({
    queryKey: ['orgs', 'directory'],
    queryFn: () => client.orgs.list({ includeDeactivated: true }),
    staleTime: 30_000,
  })
  const [createScenario, setCreateScenario] = useState<
    Extract<OrgCreationScenarioId, 'owned_clinic' | 'practice_group'> | null
  >(null)
  const [parentPreset, setParentPreset] = useState<RelationshipCreationPreset | null>(null)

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
  const showBa = relQuery.data?.hasHipaaBa === true
  const relationships = relQuery.data?.relationships ?? []

  return (
    <>
      <OrgDetailSectionHeader orgSlug={org.slug} orgName={formatOrgNameWithEhrBinding(org)} />
      <OrgOverviewPanel
        org={org}
        showHipaaBaBadge={showBa}
        orgDirectory={dirQuery.data ?? []}
        headerActions={
          <OrgChildCreateButtons org={org} onCreate={(id) => setCreateScenario(id)} />
        }
      />
      <OrgOwnershipEmptyState
        org={org}
        relationships={relationships}
        onCreateChild={(id) => setCreateScenario(id)}
        onSetParent={() => {
          const action = setParentAction(org)
          if (action != null) {
            setParentPreset(action)
          }
        }}
      />
      <OrgCreateFromParentDialog
        parent={org}
        open={createScenario != null}
        initialScenarioId={createScenario ?? undefined}
        onOpenChange={(open) => {
          if (!open) {
            setCreateScenario(null)
          }
        }}
        onCreated={(child) => {
          setCreateScenario(null)
          navigate(`/admin/orgs/${encodeURIComponent(child.slug)}`)
        }}
      />
      <AddRelationshipDialog
        preset={parentPreset}
        onOpenChange={(open) => {
          if (!open) {
            setParentPreset(null)
          }
        }}
        currentOrg={org}
        orgDirectory={dirQuery.data ?? []}
      />
    </>
  )
}
