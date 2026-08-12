import { PENDING_ACTION } from '@/lib/actionVerbs'
import type { LocationResponse } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

type AssignedLocationsListProps = {
  locations: LocationResponse[]
  loading?: boolean
  emptyDescription: string
  onRemove: (loc: LocationResponse) => void
  pendingSlug?: string | null
}

function placeLabel(loc: LocationResponse): string {
  return [loc.city, loc.state].filter((p) => p != null && p.trim().length > 0).join(', ')
}

export function AssignedLocationsList({
  locations,
  loading = false,
  emptyDescription,
  onRemove,
  pendingSlug = null,
}: AssignedLocationsListProps) {
  if (loading) {
    return <Skeleton className="h-24 w-full" />
  }

  if (locations.length === 0) {
    return <p className="text-muted-foreground text-sm">{emptyDescription}</p>
  }

  return (
    <ul className="divide-y rounded-md border">
      {locations.map((loc) => {
        const place = placeLabel(loc)
        const pending = pendingSlug === loc.slug
        return (
          <li
            key={loc.slug}
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
          >
            <div className="min-w-0">
              <div className="font-medium" data-slug={loc.slug}>
                {loc.name}
              </div>
              {place.length > 0 ? (
                <div className="text-muted-foreground text-sm">{place}</div>
              ) : null}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pendingSlug != null}
              onClick={() => onRemove(loc)}
            >
              {pending ? PENDING_ACTION.remove : 'Remove'}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
