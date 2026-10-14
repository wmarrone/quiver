import { formatOrgNameWithEhrBinding, type NoahEsActivityWindow } from '@quiver/types'
import { useState } from 'react'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { NoahEsEventActivityPanel } from '@/components/admin/orgs/NoahEsEventActivityPanel'
import { useNoahEsEventActivity } from '@/hooks/useNoahEsEventActivity'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useOrg } from '@/hooks/useOrg'
import { canAccessFeature } from '@/lib/featureAccess'
import { OrgDetailSectionHeader } from '../OrgDetailSectionHeader'
import { PracticeOnlyGuard, useOrgDetailSlug } from '../orgDetailUtils'

export default function AdminOrgNoahEsActivityRoute() {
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
            section="Webhook history"
          />
          <NoahEsActivityRouteBody orgSlug={org.slug} />
        </>
      )}
    </PracticeOnlyGuard>
  )
}

function NoahEsActivityRouteBody({ orgSlug }: { orgSlug: string }) {
  const [window, setWindow] = useState<NoahEsActivityWindow>('7d')
  const features = useFeatureAccessQuery()
  const query = useNoahEsEventActivity(orgSlug, window)
  const first = query.data?.pages[0]
  const notices = query.data?.pages.flatMap((page) => page.notices) ?? []
  return (
    <NoahEsEventActivityPanel
      loading={query.isLoading}
      error={query.isError}
      window={window}
      onWindow={setWindow}
      summary={first?.summary ?? null}
      collapses={first?.collapses ?? []}
      notices={notices}
      hasMore={query.hasNextPage}
      loadingMore={query.isFetchingNextPage}
      onMore={() => {
        void query.fetchNextPage()
      }}
      canOpenChart={canAccessFeature(features.data, 'cdr.clinical-review.read')}
      practiceSlug={orgSlug}
    />
  )
}
