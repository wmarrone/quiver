/**
 * Optional filter/prefill context when an operational list is embedded on a
 * practice, location, or operating-unit detail page — or when list toolbars
 * apply operating-unit / tag lens filters.
 */
export type OpsListContext = {
  practiceSlug?: string
  locationSlug?: string
  operatingUnitSlug?: string
  tagSlug?: string
}

/** Minimal location fields needed to resolve OU/tag filters for associated rows. */
export type OpsLocationLens = {
  slug: string
  operatingUnitSlug: string | null
  tagSlugs: readonly string[]
}

function hasSlug(value: string | null | undefined): value is string {
  return value != null && value.length > 0
}

function associatedLocationSlugs(row: {
  locationSlug: string | null
  appliesToLocationSlugs: string[]
}): string[] {
  const slugs: string[] = []
  if (hasSlug(row.locationSlug)) slugs.push(row.locationSlug)
  for (const slug of row.appliesToLocationSlugs) {
    if (slug.length > 0) slugs.push(slug)
  }
  return slugs
}

/**
 * When an operating-unit or tag filter is active, match if any associated
 * location satisfies every active OU/tag constraint.
 */
export function matchesOperatingUnitOrTag(
  associatedSlugs: readonly string[],
  ctx: OpsListContext,
  locations: readonly OpsLocationLens[],
): boolean {
  const needsOu = hasSlug(ctx.operatingUnitSlug)
  const needsTag = hasSlug(ctx.tagSlug)
  if (!needsOu && !needsTag) return true
  if (associatedSlugs.length === 0) return false

  const bySlug = new Map(locations.map((l) => [l.slug, l]))
  for (const slug of associatedSlugs) {
    const loc = bySlug.get(slug)
    if (loc == null) continue
    if (needsOu && loc.operatingUnitSlug !== ctx.operatingUnitSlug) continue
    if (needsTag && !loc.tagSlugs.includes(ctx.tagSlug!)) continue
    return true
  }
  return false
}

export function contractMatchesOpsContext(
  row: {
    ownerOrgSlug: string
    scope: string
    locationSlug: string | null
    appliesToLocationSlugs: string[]
    appliesToPracticeSlugs: string[]
  },
  ctx: OpsListContext,
  locations: readonly OpsLocationLens[] = [],
): boolean {
  if (hasSlug(ctx.locationSlug)) {
    const slug = ctx.locationSlug
    if (!(row.locationSlug === slug || row.appliesToLocationSlugs.includes(slug))) {
      return false
    }
  } else if (hasSlug(ctx.practiceSlug)) {
    const slug = ctx.practiceSlug
    const practiceOk =
      row.ownerOrgSlug === slug ||
      (row.scope === 'network' &&
        (row.appliesToPracticeSlugs.length === 0 || row.appliesToPracticeSlugs.includes(slug)))
    if (!practiceOk) return false
  }

  return matchesOperatingUnitOrTag(associatedLocationSlugs(row), ctx, locations)
}

export function licenseMatchesOpsContext(
  row: {
    ownerOrgSlug: string
    scope: string
    locationSlug: string | null
    appliesToLocationSlugs: string[]
    appliesToPracticeSlugs: string[]
  },
  ctx: OpsListContext,
  locations: readonly OpsLocationLens[] = [],
): boolean {
  return contractMatchesOpsContext(row, ctx, locations)
}

export function equipmentMatchesOpsContext(
  row: { ownerOrgSlug: string; locationSlugs: string[] },
  ctx: OpsListContext,
  locations: readonly OpsLocationLens[] = [],
): boolean {
  if (hasSlug(ctx.locationSlug)) {
    if (!row.locationSlugs.includes(ctx.locationSlug)) return false
  } else if (hasSlug(ctx.practiceSlug)) {
    if (row.ownerOrgSlug !== ctx.practiceSlug) return false
  }

  return matchesOperatingUnitOrTag(row.locationSlugs, ctx, locations)
}

export function locationMatchesOpsContext(
  row: {
    ownerOrgSlug: string
    slug: string
    operatingUnitSlug?: string | null
    tagSlugs?: readonly string[]
  },
  ctx: OpsListContext,
): boolean {
  if (hasSlug(ctx.locationSlug) && row.slug !== ctx.locationSlug) {
    return false
  }
  if (hasSlug(ctx.practiceSlug) && row.ownerOrgSlug !== ctx.practiceSlug) {
    return false
  }
  if (hasSlug(ctx.operatingUnitSlug) && row.operatingUnitSlug !== ctx.operatingUnitSlug) {
    return false
  }
  if (hasSlug(ctx.tagSlug) && !(row.tagSlugs ?? []).includes(ctx.tagSlug)) {
    return false
  }
  return true
}

/** Merge embedded page context with toolbar OU/tag filter selections. */
export function mergeOpsListContext(
  context: OpsListContext | undefined,
  filters: { operatingUnitSlug?: string; tagSlug?: string },
): OpsListContext {
  const base = context ?? {}
  return {
    ...base,
    ...(hasSlug(filters.operatingUnitSlug)
      ? { operatingUnitSlug: filters.operatingUnitSlug }
      : {}),
    ...(hasSlug(filters.tagSlug) ? { tagSlug: filters.tagSlug } : {}),
  }
}
