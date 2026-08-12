import type { LocationResponse, PatchLocationRequest } from '@quiver/types'

export type LocationAssignmentPatch = {
  slug: string
  body: PatchLocationRequest
}

function selectedSet(slugs: Iterable<string>): Set<string> {
  return new Set(slugs)
}

/** Exclusive operating-unit membership: assign selected sites, clear unselected members. */
export function patchesForOperatingUnitAssignment(opts: {
  unitSlug: string
  locations: LocationResponse[]
  selectedSlugs: Iterable<string>
}): LocationAssignmentPatch[] {
  const selected = selectedSet(opts.selectedSlugs)
  const patches: LocationAssignmentPatch[] = []
  for (const loc of opts.locations) {
    const isMember = loc.operatingUnitSlug === opts.unitSlug
    const shouldBe = selected.has(loc.slug)
    if (isMember === shouldBe) continue
    patches.push({
      slug: loc.slug,
      body: { operatingUnitSlug: shouldBe ? opts.unitSlug : null },
    })
  }
  return patches
}

/**
 * Overlapping tag membership: add or remove this tag only; other tags on the location stay.
 */
export function patchesForTagAssignment(opts: {
  tagSlug: string
  locations: LocationResponse[]
  selectedSlugs: Iterable<string>
}): LocationAssignmentPatch[] {
  const selected = selectedSet(opts.selectedSlugs)
  const patches: LocationAssignmentPatch[] = []
  for (const loc of opts.locations) {
    const isMember = loc.tagSlugs.includes(opts.tagSlug)
    const shouldBe = selected.has(loc.slug)
    if (isMember === shouldBe) continue
    const next = shouldBe
      ? [...loc.tagSlugs, opts.tagSlug]
      : loc.tagSlugs.filter((s) => s !== opts.tagSlug)
    patches.push({
      slug: loc.slug,
      body: { tagSlugs: next },
    })
  }
  return patches
}
