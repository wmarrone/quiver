import { DataFileImportPanel } from '@/components/admin/orgs/DataFileImportPanel'
import { formatOrgNameWithEhrBinding } from '@quiver/types'
import { useOrg } from '@/hooks/useOrg'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { OrgDetailSectionHeader } from './OrgDetailSectionHeader'
import { PracticeOnlyGuard, useOrgDetailSlug } from './orgDetailUtils'

export default function AdminOrgDataImportsRoute() {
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
          <OrgDetailSectionHeader orgSlug={org.slug} orgName={formatOrgNameWithEhrBinding(org)} section="Data imports" />
          <DataFileImportPanel org={org} />
        </>
      )}
    </PracticeOnlyGuard>
  )
}
