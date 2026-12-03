import { QueryError } from '@/components/common/QueryError'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { StaffLicensesSection } from '@/components/operational/StaffLicensesSection'
import { StaffNpiCard } from '@/components/operational/StaffNpiCard'
import { useStaffProviderDetail } from '@/hooks/useStaff'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'

export default function OperationalStaffDetailRoute() {
  const { userSlug } = useParams<{ userSlug: string }>()
  const [showDeactivated, setShowDeactivated] = useState(false)
  const detailQuery = useStaffProviderDetail(userSlug, { includeDeactivated: showDeactivated })

  if (detailQuery.isLoading) {
    return (
      <div className="space-y-4" aria-label="Loading provider">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (detailQuery.isError) {
    return (
      <div className="space-y-4">
        <Button asChild variant="ghost" size="sm">
          <Link to="/operational/staff">
            <ArrowLeft className="mr-1.5 size-4" />
            Back to Staff
          </Link>
        </Button>
        <QueryError
          message="Could not load provider record."
          onRetry={() => void detailQuery.refetch()}
        />
      </div>
    )
  }

  const detail = detailQuery.data
  if (detail == null) return null

  const fullName = `${detail.firstName} ${detail.lastName}`

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link to="/operational/staff">
            <ArrowLeft className="mr-1.5 size-4" />
            Back to Staff
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link to="/operational/licensure">Renewals queue</Link>
        </Button>
      </div>

      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{fullName}</h1>
        <div className="flex flex-wrap gap-2">
          {detail.practices.map((p) => (
            <Badge key={p.slug} variant="secondary">
              {p.name}
            </Badge>
          ))}
          {detail.locations.map((l) => (
            <Badge key={l.slug} variant="outline">
              {l.name}
            </Badge>
          ))}
        </div>
      </div>

      <StaffNpiCard userSlug={detail.userSlug} npiNumber={detail.npiNumber} />

      <StaffLicensesSection
        userSlug={detail.userSlug}
        fullName={fullName}
        licenses={detail.licenses}
        showDeactivated={showDeactivated}
        onShowDeactivatedChange={setShowDeactivated}
      />

      <div className="space-y-3 border-t pt-6">
        <DocumentsPanel
          hostType="staff"
          hostSlug={detail.userSlug}
          hostLabel={fullName}
          heading="License copies"
          description="Uploaded license copies are scoped to your organizations in scope. Other practices sharing this provider cannot see files uploaded by your organization; an authorized parent Network can see copies across its assigned practices."
          inline
          defaultDocumentType="license"
          allowedDocumentTypes={['license']}
        />
      </div>
    </div>
  )
}
