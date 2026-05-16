import { AuthDomainDetailPanel } from '@/components/admin/authDomains/AuthDomainDetailPanel'
import { useAuthDomain } from '@/hooks/useAuthDomain'
import { useApiClient } from '@/providers/ApiClientProvider'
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
  const dirQuery = useQuery({
    queryKey: ['orgs', 'directory', { includeDeactivated: true }],
    queryFn: () => client.orgs.list({ includeDeactivated: true }),
  })
  const orgDirectory = dirQuery.data ?? []
  const organization =
    orgId != null ? (orgDirectory.find((o) => o.id === orgId) ?? undefined) : undefined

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
      organization={organization}
      orgDirectory={orgDirectory}
      onDeleted={() => navigate('/admin/auth-domains')}
    />
  )
}
