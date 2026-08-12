import {
  patchesForOperatingUnitAssignment,
  patchesForTagAssignment,
} from '@/components/operational/locationAssignmentPatches'
import { useLocationsList, useUpdateLocationMutation } from '@/hooks/useLocations'
import { useOperatingUnitsList } from '@/hooks/useOperatingUnits'
import { PENDING_ACTION } from '@/lib/actionVerbs'
import type { LocationResponse } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

type AssignLocationsDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  ownerPracticeSlug: string
} & (
  | { mode: 'operating_unit'; unitSlug: string; unitName: string }
  | { mode: 'location_tag'; tagSlug: string; tagName: string }
)

function isMember(loc: LocationResponse, props: AssignLocationsDialogProps): boolean {
  if (props.mode === 'operating_unit') return loc.operatingUnitSlug === props.unitSlug
  return loc.tagSlugs.includes(props.tagSlug)
}

function cityState(loc: LocationResponse): string {
  return [loc.city, loc.state].filter((p) => p != null && p.trim().length > 0).join(', ')
}

export function AssignLocationsDialog(props: AssignLocationsDialogProps) {
  const { open, onOpenChange, ownerPracticeSlug } = props
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const unitsQuery = useOperatingUnitsList({})
  const updateMut = useUpdateLocationMutation()
  const [selected, setSelected] = useState<Set<string>>(() => new Set())

  const practiceLocations = useMemo(() => {
    return [...(locationsQuery.data ?? [])]
      .filter((l) => l.ownerOrgSlug === ownerPracticeSlug)
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [locationsQuery.data, ownerPracticeSlug])

  const unitNameBySlug = useMemo(() => {
    const m = new Map<string, string>()
    for (const u of unitsQuery.data ?? []) {
      m.set(u.slug, u.name)
    }
    return m
  }, [unitsQuery.data])

  useEffect(() => {
    if (!open) return
    setSelected(new Set(practiceLocations.filter((l) => isMember(l, props)).map((l) => l.slug)))
    // Reset from current membership whenever the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, practiceLocations])

  const title =
    props.mode === 'operating_unit'
      ? `Assign locations to ${props.unitName}`
      : `Assign locations to ${props.tagName}`
  const description =
    props.mode === 'operating_unit'
      ? 'Each location belongs to at most one operating unit. Checking a location that is already in another unit moves it here.'
      : 'Tags may overlap. Checking adds this tag; unchecking removes it without changing other tags or the operating unit.'

  async function onSave() {
    const patches =
      props.mode === 'operating_unit'
        ? patchesForOperatingUnitAssignment({
            unitSlug: props.unitSlug,
            locations: practiceLocations,
            selectedSlugs: selected,
          })
        : patchesForTagAssignment({
            tagSlug: props.tagSlug,
            locations: practiceLocations,
            selectedSlugs: selected,
          })
    if (patches.length === 0) {
      onOpenChange(false)
      return
    }
    try {
      await Promise.all(patches.map((p) => updateMut.mutateAsync({ slug: p.slug, body: p.body })))
      toast.success('Location assignments saved.')
      onOpenChange(false)
    } catch {
      toast.error('Could not save location assignments.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {locationsQuery.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : locationsQuery.isError ? (
          <p className="text-destructive text-sm" role="alert">
            Failed to load locations.
          </p>
        ) : practiceLocations.length === 0 ? (
          <p className="text-muted-foreground text-sm">No locations in this practice yet.</p>
        ) : (
          <ul className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
            {practiceLocations.map((loc) => {
              const checked = selected.has(loc.slug)
              const otherUnit =
                props.mode === 'operating_unit' &&
                loc.operatingUnitSlug != null &&
                loc.operatingUnitSlug !== props.unitSlug
                  ? (unitNameBySlug.get(loc.operatingUnitSlug) ?? loc.operatingUnitSlug)
                  : null
              const id = `assign-loc-${loc.slug}`
              const place = cityState(loc)
              return (
                <li key={loc.slug} className="flex items-start gap-2">
                  <Checkbox
                    id={id}
                    checked={checked}
                    disabled={updateMut.isPending}
                    onCheckedChange={(c) => {
                      setSelected((prev) => {
                        const next = new Set(prev)
                        if (c === true) next.add(loc.slug)
                        else next.delete(loc.slug)
                        return next
                      })
                    }}
                  />
                  <Label
                    htmlFor={id}
                    className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 font-normal"
                  >
                    <span className="font-medium">{loc.name}</span>
                    <span className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
                      {place.length > 0 ? <span>{place}</span> : null}
                      {otherUnit != null ? (
                        <Badge variant="outline" className="font-normal">
                          Currently in {otherUnit}
                        </Badge>
                      ) : null}
                      {props.mode === 'operating_unit' &&
                      loc.operatingUnitSlug == null &&
                      !checked ? (
                        <Badge variant="secondary" className="font-normal">
                          Unassigned
                        </Badge>
                      ) : null}
                    </span>
                  </Label>
                </li>
              )
            })}
          </ul>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={updateMut.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void onSave()}
            disabled={updateMut.isPending || locationsQuery.isLoading}
          >
            {updateMut.isPending ? PENDING_ACTION.save : 'Save assignments'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
