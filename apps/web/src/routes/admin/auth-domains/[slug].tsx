import { AuthDomainDetailPanel } from '@/components/admin/authDomains/AuthDomainDetailPanel'
import { useAuthDomain } from '@/hooks/useAuthDomain'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { OrgResponse } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Link, useNavigate, useParams } from 'react-router-dom'

export default function AdminAuthDomainDetailRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : undefined
  const domainQuery = useAuthDomain(slug)
  const navigate = useNavigate()
  const client = useApiClient()

  const orgId = domainQuery.data?.orgId
  const orgQuery = useQuery({
    queryKey: ['org', 'by-id-from-directory', orgId],
    enabled: orgId != null,
    queryFn: async (): Promise<OrgResponse | null> => {
      const orgs = await client.orgs.list({ includeDeactivated: true })
      return orgs.find((o) => o.id === orgId) ?? null
    },
  })

  if (domainQuery.isLoading || slug == null) {
    return (
      <div className="w-full space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (domainQuery.isError || domainQuery.data == null) {
    return (
      <div className="w-full space-y-4 py-8">
        <p className="text-destructive text-sm" role="alert">
          Auth domain not found or you do not have access.
        </p>
        <Button type="button" variant="outline" asChild>
          <Link to="/admin/auth-domains">Back to auth domains</Link>
        </Button>
      </div>
    )
  }

  return (
    <AuthDomainDetailPanel
      variant="page"
      authDomain={domainQuery.data}
      organization={orgQuery.data ?? undefined}
      onDeleted={() => navigate('/admin/auth-domains')}
    />
  )
}
