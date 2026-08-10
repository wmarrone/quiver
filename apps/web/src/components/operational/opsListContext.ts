/**
 * Optional filter/prefill context when an operational list is embedded on a
 * practice or location detail page.
 */
export type OpsListContext = {
  practiceSlug?: string
  locationSlug?: string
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
): boolean {
  if (ctx.locationSlug != null && ctx.locationSlug.length > 0) {
    const slug = ctx.locationSlug
    return row.locationSlug === slug || row.appliesToLocationSlugs.includes(slug)
  }
  if (ctx.practiceSlug != null && ctx.practiceSlug.length > 0) {
    const slug = ctx.practiceSlug
    if (row.ownerOrgSlug === slug) return true
    if (row.scope === 'network') {
      return row.appliesToPracticeSlugs.length === 0 || row.appliesToPracticeSlugs.includes(slug)
    }
  }
  return true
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
): boolean {
  return contractMatchesOpsContext(row, ctx)
}

export function equipmentMatchesOpsContext(
  row: { ownerOrgSlug: string; locationSlugs: string[] },
  ctx: OpsListContext,
): boolean {
  if (ctx.locationSlug != null && ctx.locationSlug.length > 0) {
    return row.locationSlugs.includes(ctx.locationSlug)
  }
  if (ctx.practiceSlug != null && ctx.practiceSlug.length > 0) {
    return row.ownerOrgSlug === ctx.practiceSlug
  }
  return true
}

export function locationMatchesOpsContext(
  row: { ownerOrgSlug: string; slug: string },
  ctx: OpsListContext,
): boolean {
  if (ctx.locationSlug != null && ctx.locationSlug.length > 0) {
    return row.slug === ctx.locationSlug
  }
  if (ctx.practiceSlug != null && ctx.practiceSlug.length > 0) {
    return row.ownerOrgSlug === ctx.practiceSlug
  }
  return true
}
