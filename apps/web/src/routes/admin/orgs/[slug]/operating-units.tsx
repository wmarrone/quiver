import { OperatingUnitsHelpDialog } from '@/components/operational/OperatingUnitsHelpDialog'
import {
  OPERATING_UNIT_LIST_SUBTITLE,
  type OperatingUnitHelpVariant,
} from '@/components/operational/operatingUnitHelp'
import { OperationalOperatingUnitsList } from '@/components/operational/OperationalOperatingUnitsList'
import { useOrg } from '@/hooks/useOrg'
import { formatOrgNameWithEhrBinding } from '@quiver/types'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useParams } from 'react-router-dom'
import { OrgDetailSectionHeader } from './OrgDetailSectionHeader'

export default function AdminOrgOperatingUnitsRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : ''
  const orgQuery = useOrg(slug.length > 0 ? slug : undefined)

  if (orgQuery.isLoading || slug.length === 0) {
    return (
      <div className="w-full space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  const org = orgQuery.data
  const variant: OperatingUnitHelpVariant =
    org?.isPracticeGroup === true ? 'practiceGroup' : 'practice'

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <OrgDetailSectionHeader
        orgSlug={slug}
        orgName={formatOrgNameWithEhrBinding(org)}
        section="Operating units"
        headingAccessory={
          <OperatingUnitsHelpDialog variant={variant} showOperatorDocsLink />
        }
      />
      <p className="text-muted-foreground text-sm">{OPERATING_UNIT_LIST_SUBTITLE[variant]}</p>
      <OperationalOperatingUnitsList
        ownerPracticeSlug={slug}
        isPracticeGroup={org?.isPracticeGroup === true}
        variant={variant}
        unitHref={(unitSlug) =>
          `/admin/orgs/${encodeURIComponent(slug)}/operating-units/${encodeURIComponent(unitSlug)}`
        }
      />
    </div>
  )
}
