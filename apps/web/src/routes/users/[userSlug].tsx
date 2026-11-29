import { UserAccessTab } from '@/components/users/UserAccessTab'
import { UserMembershipsPanel } from '@/components/users/UserMembershipsPanel'
import { useSessionQuery } from '@/hooks/useSession'
import { useUserGet } from '@/hooks/useUsers'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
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
import { Link, useParams } from 'react-router-dom'

export default function OrgUserDetailRoute() {
  const { userSlug: userSlugParam } = useParams()
  const userSlug = userSlugParam != null ? decodeURIComponent(userSlugParam) : ''
  const userQuery = useUserGet(userSlug.length > 0 ? userSlug : undefined)
  const { data: session } = useSessionQuery()
  const usersLabel =
    session?.principal.orgType === PLATFORM_ORG_TYPE_CODE ? 'Platform Users' : 'Users'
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
              <Link to="/users">{usersLabel}</Link>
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
          Could not load user.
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
              <UserMembershipsPanel userSlug={user.slug} userEmail={user.email} />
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
