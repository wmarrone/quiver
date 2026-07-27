/**
 * Which colour families in the Tailwind palette section are ours vs stock Tailwind.
 * Mirrors the `@theme` ramp block in `packages/core-ui/src/styles/globals.css` —
 * keep in sync when adding or removing ramps there.
 *
 * Two distinct kinds, which the page labels differently:
 *  - 'brand'    families Tailwind has no equivalent for; we added them outright.
 *  - 'override' families that exist in stock Tailwind and whose ramp we replaced,
 *               so `bg-red-500` renders Danger rather than Tailwind's red.
 * Anything absent from both lists is stock Tailwind and off-palette.
 */

/** Added by us — no stock Tailwind ramp of this name. */
export const TAILWIND_PALETTE_BRAND_FAMILIES = ['gold', 'night', 'forest'] as const

/** Stock Tailwind ramps we replace with brand-derived values. */
export const TAILWIND_PALETTE_OVERRIDE_FAMILIES = ['amber', 'red', 'pink', 'violet'] as const

export type TailwindPaletteBrandFamily = (typeof TAILWIND_PALETTE_BRAND_FAMILIES)[number]
export type TailwindPaletteOverrideFamily = (typeof TAILWIND_PALETTE_OVERRIDE_FAMILIES)[number]

/** How a family should be labelled; `null` means untouched stock Tailwind. */
export type TailwindPaletteFamilyKind = 'brand' | 'override' | null

const BRAND_SET: ReadonlySet<string> = new Set(TAILWIND_PALETTE_BRAND_FAMILIES)
const OVERRIDE_SET: ReadonlySet<string> = new Set(TAILWIND_PALETTE_OVERRIDE_FAMILIES)

export function tailwindPaletteFamilyKind(family: string): TailwindPaletteFamilyKind {
  if (BRAND_SET.has(family)) return 'brand'
  if (OVERRIDE_SET.has(family)) return 'override'
  return null
}

/**
 * True for any family we control, brand-added or override. Backs the
 * "customised only" filter, which cares about ours-vs-stock, not which kind.
 */
export function isTailwindPaletteOverrideFamily(family: string): boolean {
  return tailwindPaletteFamilyKind(family) !== null
}
