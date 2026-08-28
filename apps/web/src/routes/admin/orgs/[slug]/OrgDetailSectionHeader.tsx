import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@quiver/core-ui/components/ui/breadcrumb'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

type OrgDetailSectionHeaderProps = {
  orgSlug: string
  orgName: string
  /** When omitted, the org name is the current page (Overview). */
  section?: string
  headingAccessory?: ReactNode
}

export function OrgDetailSectionHeader({
  orgSlug,
  orgName,
  section,
  headingAccessory,
}: OrgDetailSectionHeaderProps) {
  const orgPath = `/admin/orgs/${encodeURIComponent(orgSlug)}`

  return (
    <div className="min-w-0 space-y-2" data-slug={orgSlug}>
      <Breadcrumb className="w-full min-w-0">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to="/admin/orgs">Organizations</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          {section != null ? (
            <>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link to={orgPath}>{orgName}</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{section}</BreadcrumbPage>
              </BreadcrumbItem>
            </>
          ) : (
            <BreadcrumbItem>
              <BreadcrumbPage>{orgName}</BreadcrumbPage>
            </BreadcrumbItem>
          )}
        </BreadcrumbList>
      </Breadcrumb>
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{section ?? orgName}</h1>
        {headingAccessory}
      </div>
    </div>
  )
}
