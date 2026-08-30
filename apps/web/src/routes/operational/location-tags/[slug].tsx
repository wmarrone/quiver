import { AssignLocationsDialog } from '@/components/operational/AssignLocationsDialog'
import { AssignedLocationsList } from '@/components/operational/AssignedLocationsList'
import { DeactivateLocationTagDialog } from '@/components/operational/DeactivateLocationTagDialog'
import { LocationTagForm } from '@/components/operational/LocationTagForm'
import { useLocationTagGet } from '@/hooks/useLocationTags'
import { useLocationsList, useUpdateLocationMutation } from '@/hooks/useLocations'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@quiver/core-ui/components/ui/breadcrumb'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { formatOrgNameWithEhrBinding } from '@quiver/types'
import { Fragment, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'

const OPERATIONAL_TAGS_LIST = '/operational/location-tags'

export type LocationTagDetailRouteProps = {
  tagSlug?: string
  listHref?: string
  practiceHref?: (ownerOrgSlug: string) => string
  afterDeactivateHref?: string
  parentCrumbs?: { label: string; href: string }[]
}

export default function OperationalLocationTagDetailRoute({
  tagSlug: tagSlugProp,
  listHref = OPERATIONAL_TAGS_LIST,
  practiceHref = (ownerOrgSlug) => `/operational/practices/${encodeURIComponent(ownerOrgSlug)}`,
  afterDeactivateHref = OPERATIONAL_TAGS_LIST,
  parentCrumbs = [],
}: LocationTagDetailRouteProps = {}) {
  const { slug: rawSlug, tagSlug: rawTagSlug } = useParams<{ slug?: string; tagSlug?: string }>()
  const slug =
    tagSlugProp ??
    (rawTagSlug != null && rawTagSlug.length > 0
      ? decodeURIComponent(rawTagSlug)
      : rawSlug != null
        ? decodeURIComponent(rawSlug)
        : '')
  const [editOpen, setEditOpen] = useState(false)
  const [deactivateOpen, setDeactivateOpen] = useState(false)
  const [assignOpen, setAssignOpen] = useState(false)
  const [removingSlug, setRemovingSlug] = useState<string | null>(null)
  const tagQuery = useLocationTagGet(slug.length > 0 ? slug : undefined)
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const updateLocationMut = useUpdateLocationMutation()

  const tag = tagQuery.data

  const members = useMemo(() => {
    if (tag == null) return []
    return [...(locationsQuery.data ?? [])]
      .filter((l) => l.ownerOrgSlug === tag.ownerOrgSlug && l.tagSlugs.includes(tag.slug))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [locationsQuery.data, tag])

  if (tagQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (slug.length === 0 || tag == null) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Location tag not found.
      </p>
    )
  }

  const tagSlug = tag.slug

  async function removeFromTag(loc: { slug: string; name: string; tagSlugs: string[] }) {
    setRemovingSlug(loc.slug)
    try {
      await updateLocationMut.mutateAsync({
        slug: loc.slug,
        body: { tagSlugs: loc.tagSlugs.filter((s) => s !== tagSlug) },
      })
      toast.success(`Removed ${loc.name} from this tag.`)
    } catch {
      toast.error('Could not remove location.')
    } finally {
      setRemovingSlug(null)
    }
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <Breadcrumb className="w-full min-w-0">
        <BreadcrumbList>
          {parentCrumbs.map((crumb) => (
            <Fragment key={crumb.href}>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link to={crumb.href}>{crumb.label}</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
            </Fragment>
          ))}
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to={listHref}>Location tags</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{tag.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div data-slug={tag.slug}>
          <h1 className="text-2xl font-semibold tracking-tight">{tag.name}</h1>
          <p className="text-muted-foreground text-sm">
            Location tag in{' '}
            <Link to={practiceHref(tag.ownerOrgSlug)} className="text-primary hover:underline">
              {formatOrgNameWithEhrBinding({
                name: tag.ownerName,
                ehrSystem: tag.ownerEhrSystem,
                ehrPracticeId: tag.ownerEhrPracticeId,
              })}
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setDeactivateOpen(true)}>
            Deactivate
          </Button>
          <Button type="button" onClick={() => setEditOpen(true)}>
            Edit
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <CardTitle className="text-base">
            Locations
            <span className="text-muted-foreground ml-2 text-sm font-normal tabular-nums">
              ({members.length})
            </span>
          </CardTitle>
          <Button type="button" size="sm" onClick={() => setAssignOpen(true)}>
            Assign locations
          </Button>
        </CardHeader>
        <CardContent>
          <AssignedLocationsList
            locations={members}
            loading={locationsQuery.isLoading}
            emptyDescription="No locations have this tag yet. Assign locations to use it as a filter."
            onRemove={(loc) => void removeFromTag(loc)}
            pendingSlug={removingSlug}
          />
        </CardContent>
      </Card>

      <LocationTagForm open={editOpen} onOpenChange={setEditOpen} tag={tag} />
      <AssignLocationsDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        mode="location_tag"
        tagSlug={tag.slug}
        tagName={tag.name}
        ownerPracticeSlug={tag.ownerOrgSlug}
      />
      <DeactivateLocationTagDialog
        tag={tag}
        open={deactivateOpen}
        onOpenChange={setDeactivateOpen}
        afterDeactivateHref={afterDeactivateHref}
      />
    </div>
  )
}
