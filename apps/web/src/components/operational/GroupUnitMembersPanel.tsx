import { useLocationsList } from '@/hooks/useLocations'
import {
  useOperatingUnitsList,
  useReplaceOperatingUnitMembersMutation,
} from '@/hooks/useOperatingUnits'
import type { OperatingUnitResponse } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { toast } from 'sonner'
import { useEffect, useMemo, useState } from 'react'

type GroupUnitMembersPanelProps = {
  unit: OperatingUnitResponse
}

function sameSlugSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false
  }
  const seen = new Set(a)
  return b.every((slug) => seen.has(slug))
}

export function GroupUnitMembersPanel({ unit }: GroupUnitMembersPanelProps) {
  const unitsQuery = useOperatingUnitsList({})
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const replaceMut = useReplaceOperatingUnitMembersMutation()

  const takenByOtherGroups = useMemo(() => {
    const leafs = new Set<string>()
    const locs = new Set<string>()
    for (const u of unitsQuery.data ?? []) {
      if (u.deactivatedAt != null || u.kind !== 'group' || u.slug === unit.slug) continue
      for (const m of u.memberLeafUnits ?? []) leafs.add(m.slug)
      for (const m of u.memberLocations ?? []) locs.add(m.slug)
    }
    return { leafs, locs }
  }, [unitsQuery.data, unit.slug])

  const leafCandidates = useMemo(
    () =>
      (unitsQuery.data ?? []).filter(
        (u) =>
          u.deactivatedAt == null &&
          u.kind === 'leaf' &&
          u.slug !== unit.slug &&
          !takenByOtherGroups.leafs.has(u.slug),
      ),
    [unitsQuery.data, unit.slug, takenByOtherGroups.leafs],
  )
  const unassignedLocations = useMemo(
    () =>
      (locationsQuery.data ?? []).filter(
        (l) =>
          l.deactivatedAt == null &&
          l.operatingUnitSlug == null &&
          !takenByOtherGroups.locs.has(l.slug),
      ),
    [locationsQuery.data, takenByOtherGroups.locs],
  )

  const savedLeafSlugs = useMemo(
    () => (unit.memberLeafUnits ?? []).map((m) => m.slug),
    [unit.memberLeafUnits],
  )
  const savedLocationSlugs = useMemo(
    () => (unit.memberLocations ?? []).map((m) => m.slug),
    [unit.memberLocations],
  )
  const [leafSlugs, setLeafSlugs] = useState<string[]>(savedLeafSlugs)
  const [locationSlugs, setLocationSlugs] = useState<string[]>(savedLocationSlugs)

  const dirty =
    !sameSlugSet(leafSlugs, savedLeafSlugs) || !sameSlugSet(locationSlugs, savedLocationSlugs)

  useEffect(() => {
    setLeafSlugs((unit.memberLeafUnits ?? []).map((m) => m.slug))
    setLocationSlugs((unit.memberLocations ?? []).map((m) => m.slug))
  }, [unit.memberLeafUnits, unit.memberLocations])

  async function save() {
    try {
      await replaceMut.mutateAsync({
        slug: unit.slug,
        body: { leafUnitSlugs: leafSlugs, locationSlugs },
      })
      toast.success('Group unit members updated.')
    } catch {
      toast.error('Could not update members.')
    }
  }

  function toggle(list: string[], slug: string, on: boolean): string[] {
    return on ? [...list, slug] : list.filter((s) => s !== slug)
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm font-medium">Matching units on each EHR practice</p>
        <p className="text-muted-foreground mb-2 text-xs">
          Preferred: add the matching unit from each EHR practice.
        </p>
        <div className="flex max-h-48 flex-col gap-2 overflow-y-auto rounded-md border p-3">
          {leafCandidates.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No matching units on the member practices yet.
            </p>
          ) : (
            leafCandidates.map((ou) => (
              <label key={ou.slug} className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={leafSlugs.includes(ou.slug)}
                  disabled={replaceMut.isPending}
                  onCheckedChange={(v) =>
                    setLeafSlugs((prev) => toggle(prev, ou.slug, v === true))
                  }
                />
                <span>
                  {ou.name}
                  <span className="text-muted-foreground"> · {ou.ownerName}</span>
                </span>
              </label>
            ))
          )}
        </div>
      </div>
      <div>
        <p className="text-sm font-medium">Sites that do not have a unit yet</p>
        <p className="text-muted-foreground mb-2 text-xs">
          Use only for sites that have not been assigned to a practice unit.
        </p>
        <div className="flex max-h-36 flex-col gap-2 overflow-y-auto rounded-md border p-3">
          {unassignedLocations.length === 0 ? (
            <p className="text-muted-foreground text-sm">No unassigned locations.</p>
          ) : (
            unassignedLocations.map((loc) => (
              <label key={loc.slug} className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={locationSlugs.includes(loc.slug)}
                  disabled={replaceMut.isPending}
                  onCheckedChange={(v) =>
                    setLocationSlugs((prev) => toggle(prev, loc.slug, v === true))
                  }
                />
                <span>
                  {loc.name}
                  <span className="text-muted-foreground"> · {loc.ownerName}</span>
                </span>
              </label>
            ))
          )}
        </div>
      </div>
      <div>
        <Button
          type="button"
          size="sm"
          onClick={() => void save()}
          disabled={replaceMut.isPending || !dirty}
        >
          Save members
        </Button>
      </div>
    </div>
  )
}
