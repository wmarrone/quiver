import { useOrg } from '@/hooks/useOrg'
import { ORG_TYPE_BY_CODE, type OrgResponse } from '@quiver/types'
import type { ReactNode } from 'react'
import { Navigate, useParams } from 'react-router-dom'

export function useOrgDetailSlug(): string | undefined {
  const { slug: slugParam } = useParams()
  return slugParam != null ? decodeURIComponent(slugParam) : undefined
}

export function isPracticeOrgType(orgType: number): boolean {
  const key = ORG_TYPE_BY_CODE.get(orgType)?.key
  return key === 'aud_practice' || key === 'ent_practice'
}

/** Redirect non-practice orgs away from practice-only section routes. */
export function PracticeOnlyGuard({
  children,
}: {
  children: (org: OrgResponse) => ReactNode
}): ReactNode {
  const slug = useOrgDetailSlug()
  const orgQuery = useOrg(slug)

  if (orgQuery.isLoading || slug == null) {
    return null
  }
  if (orgQuery.isError || orgQuery.data == null) {
    return <Navigate to="/admin/orgs" replace />
  }
  if (!isPracticeOrgType(orgQuery.data.type)) {
    return <Navigate to={`/admin/orgs/${encodeURIComponent(orgQuery.data.slug)}`} replace />
  }
  return <>{children(orgQuery.data)}</>
}
