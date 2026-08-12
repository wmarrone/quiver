import { EmptyState } from '@/components/common/EmptyState'
import { DeactivateLocationTagDialog } from '@/components/operational/DeactivateLocationTagDialog'
import { LocationTagForm } from '@/components/operational/LocationTagForm'
import { useLocationTagsList } from '@/hooks/useLocationTags'
import type { LocationTagResponse } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Tags } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

type OperationalLocationTagsListProps = {
  /** When set, only tags owned by this practice; create prefills that owner. */
  ownerPracticeSlug?: string
  /** Detail href for a tag row. Defaults to `/operational/location-tags/:slug`. */
  tagHref?: (tagSlug: string) => string
}

export function OperationalLocationTagsList({
  ownerPracticeSlug,
  tagHref,
}: OperationalLocationTagsListProps = {}) {
  const [formOpen, setFormOpen] = useState(false)
  const [editTag, setEditTag] = useState<LocationTagResponse | null>(null)
  const [deactivateTag, setDeactivateTag] = useState<LocationTagResponse | null>(null)
  const tagsQuery = useLocationTagsList({})
  const scoped = ownerPracticeSlug != null && ownerPracticeSlug.length > 0

  const rows = useMemo(() => {
    return [...(tagsQuery.data ?? [])]
      .filter((t) => !scoped || t.ownerOrgSlug === ownerPracticeSlug)
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [tagsQuery.data, ownerPracticeSlug, scoped])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <Button
          type="button"
          onClick={() => {
            setEditTag(null)
            setFormOpen(true)
          }}
        >
          Add location tag
        </Button>
      </div>

      {tagsQuery.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : tagsQuery.isError ? (
        <p className="text-destructive text-sm" role="alert">
          Failed to load location tags.
        </p>
      ) : rows.length === 0 ? (
        <EmptyState
          title="No location tags yet"
          description="Create tags for ad hoc groupings such as markets or pilots. Tags may overlap and are filter-only."
          icon={Tags}
        />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                {scoped ? null : <TableHead>Practice</TableHead>}
                <TableHead className="w-[1%] whitespace-nowrap text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((tag) => (
                <TableRow key={tag.slug}>
                  <TableCell className="font-medium" data-slug={tag.slug}>
                    <Link
                      to={
                        tagHref?.(tag.slug) ??
                        `/operational/location-tags/${encodeURIComponent(tag.slug)}`
                      }
                      className="text-primary hover:underline"
                    >
                      {tag.name}
                    </Link>
                  </TableCell>
                  {scoped ? null : (
                    <TableCell>
                      <Link
                        to={`/operational/practices/${encodeURIComponent(tag.ownerOrgSlug)}`}
                        className="text-primary hover:underline"
                      >
                        {tag.ownerName}
                      </Link>
                    </TableCell>
                  )}
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditTag(tag)
                          setFormOpen(true)
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setDeactivateTag(tag)}
                      >
                        Deactivate
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <LocationTagForm
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) setEditTag(null)
        }}
        tag={editTag}
        initialOwnerPracticeSlug={ownerPracticeSlug}
      />

      {deactivateTag != null ? (
        <DeactivateLocationTagDialog
          tag={deactivateTag}
          open={deactivateTag != null}
          onOpenChange={(open) => {
            if (!open) setDeactivateTag(null)
          }}
        />
      ) : null}
    </div>
  )
}
