import { useLocationTagsList } from '@/hooks/useLocationTags'
import { useOperatingUnitsList } from '@/hooks/useOperatingUnits'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import { CircleHelp } from 'lucide-react'
import { useMemo } from 'react'

export const OPS_LENS_ALL = 'all'

type OpsOuTagFiltersProps = {
  operatingUnitFilter: string
  onOperatingUnitChange: (value: string) => void
  tagFilter: string
  onTagChange: (value: string) => void
  /** When true, operating-unit select is omitted (page already scoped to a unit). */
  hideOperatingUnit?: boolean
  /** When true, tag select is omitted. */
  hideTag?: boolean
  /** Limit options to a practice (embedded practice/location dashboards). */
  practiceSlug?: string
}

export function OpsOuTagFilters({
  operatingUnitFilter,
  onOperatingUnitChange,
  tagFilter,
  onTagChange,
  hideOperatingUnit = false,
  hideTag = false,
  practiceSlug,
}: OpsOuTagFiltersProps) {
  const unitsQuery = useOperatingUnitsList({})
  const tagsQuery = useLocationTagsList({})

  const units = useMemo(() => {
    const list = unitsQuery.data ?? []
    const filtered =
      practiceSlug != null && practiceSlug.length > 0
        ? list.filter((u) => u.ownerOrgSlug === practiceSlug)
        : list
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name))
  }, [unitsQuery.data, practiceSlug])

  const tags = useMemo(() => {
    const list = tagsQuery.data ?? []
    const filtered =
      practiceSlug != null && practiceSlug.length > 0
        ? list.filter((t) => t.ownerOrgSlug === practiceSlug)
        : list
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name))
  }, [tagsQuery.data, practiceSlug])

  const showOperatingUnit = !hideOperatingUnit && !(unitsQuery.isSuccess && units.length === 0)
  const showTag = !hideTag && !(tagsQuery.isSuccess && tags.length === 0)

  if (!showOperatingUnit && !showTag) return null

  return (
    <>
      {showOperatingUnit ? (
        <div className="space-y-2">
          <Label>Operating unit</Label>
          <Select value={operatingUnitFilter} onValueChange={onOperatingUnitChange}>
            <SelectTrigger className="w-full sm:w-48">
              <SelectValue placeholder="Operating unit" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={OPS_LENS_ALL}>All units</SelectItem>
              {units.map((u) => (
                <SelectItem key={u.slug} value={u.slug}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      {showTag ? (
        <div className="space-y-2">
          <div className="flex items-center gap-1">
            <Label id="ops-location-tag-filter-label">Location tag</Label>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="text-muted-foreground size-6"
                    aria-label="About location tags"
                  >
                    <CircleHelp className="size-3.5" aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  An overlapping, filter-only label for locations in a practice. A location can have
                  more than one.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <Select value={tagFilter} onValueChange={onTagChange}>
            <SelectTrigger
              className="w-full sm:w-48"
              aria-labelledby="ops-location-tag-filter-label"
            >
              <SelectValue placeholder="Location tag" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={OPS_LENS_ALL}>All location tags</SelectItem>
              {tags.map((t) => (
                <SelectItem key={t.slug} value={t.slug}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
    </>
  )
}
