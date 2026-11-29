import { UserAccessTab } from '@/components/users/UserAccessTab'
import { UserMembershipsPanel } from '@/components/users/UserMembershipsPanel'
import { useOrg } from '@/hooks/useOrg'
import { useUserGet } from '@/hooks/useUsers'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@quiver/core-ui/components/ui/breadcrumb'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { formatOrgNameWithEhrBinding } from '@quiver/types'

export default function PlatformOrgUserDetailRoute() {
  const navigate = useNavigate()
  const { slug: orgSlugParam, userSlug: userSlugParam } = useParams()
  const orgSlug = orgSlugParam != null ? decodeURIComponent(orgSlugParam) : ''
  const userSlug = userSlugParam != null ? decodeURIComponent(userSlugParam) : ''
  const orgQuery = useOrg(orgSlug.length > 0 ? orgSlug : undefined)
  const userQuery = useUserGet(userSlug.length > 0 ? userSlug : undefined)

  const orgDetailPath = `/admin/orgs/${encodeURIComponent(orgSlug)}`
  const orgUsersPath = `${orgDetailPath}/users`
  const orgCrumbLabel = formatOrgNameWithEhrBinding(orgQuery.data)
  const user = userQuery.data
  const displayName =
    user != null
      ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email
      : userSlug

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
            <BreadcrumbLink asChild>
              <Link to={orgUsersPath}>Users</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{displayName}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      {userQuery.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : userQuery.isError || user == null ? (
        <p className="text-destructive text-sm" role="alert">
          Could not load user. Confirm they belong to this organization (X-Org-Context).
        </p>
      ) : (
        <>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{displayName}</h1>
            <p className="text-muted-foreground mt-1 text-sm">{user.email}</p>
          </div>

          <Tabs defaultValue="memberships">
            <TabsList>
              <TabsTrigger value="memberships">Memberships</TabsTrigger>
              <TabsTrigger value="access">Access</TabsTrigger>
            </TabsList>
            <TabsContent value="memberships" className="mt-4">
              <UserMembershipsPanel
                userSlug={user.slug}
                userEmail={user.email}
                homeOrgId={user.orgId}
                showOperatorActions
                onHomeOrgChanged={(toOrgSlug) => {
                  navigate(
                    `/admin/orgs/${encodeURIComponent(toOrgSlug)}/users/${encodeURIComponent(user.slug)}`,
                    { replace: true },
                  )
                }}
              />
            </TabsContent>
            <TabsContent value="access" className="mt-4">
              <UserAccessTab userSlug={user.slug} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  )
}
