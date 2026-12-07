import { OrgIntakeAssignmentPanel } from '@/components/admin/orgs/IntakeAssignment/OrgIntakeAssignmentPanel'
import { useOrg } from '@/hooks/useOrg'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { formatOrgNameWithEhrBinding } from '@quiver/types'
import { OrgDetailSectionHeader } from './OrgDetailSectionHeader'
import { PracticeOnlyGuard, useOrgDetailSlug } from './orgDetailUtils'

export default function AdminOrgIntakeAssignmentRoute() {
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
            section="Intake assignment"
          />
          <OrgIntakeAssignmentPanel orgSlug={org.slug} />
        </>
      )}
    </PracticeOnlyGuard>
  )
}
