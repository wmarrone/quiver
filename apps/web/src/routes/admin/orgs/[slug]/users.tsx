import { QueryError } from '@/components/common/QueryError'
import { UserList } from '@/components/users/UserList'
import { useOrg } from '@/hooks/useOrg'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@quiver/core-ui/components/ui/breadcrumb'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Link, useParams } from 'react-router-dom'
import { formatOrgNameWithEhrBinding } from '@quiver/types'

export default function PlatformOrgUsersRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : ''
  const orgQuery = useOrg(slug.length > 0 ? slug : undefined)
  const orgDetailPath = `/admin/orgs/${encodeURIComponent(slug)}`
  const orgCrumbLabel = formatOrgNameWithEhrBinding(orgQuery.data)

  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <Breadcrumb className="w-full min-w-0">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to="/admin/orgs">Organizations</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to={orgDetailPath}>{orgCrumbLabel}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Users</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      {orgQuery.isError ? (
        <QueryError
          message="Failed to load organization."
          onRetry={() => void orgQuery.refetch()}
        />
      ) : orgQuery.data == null ? (
        <div className="space-y-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <UserList
          effectiveOrgTypeForUsers={orgQuery.data.type}
          isPracticeGroupForUsers={orgQuery.data.isPracticeGroup === true}
          showOperatorImpersonate
        />
      )}
    </div>
  )
}
