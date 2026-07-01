/**
 * Families whose `--color-*` ramps are overridden in
 * `packages/core-ui/src/styles/globals.css` (@theme block).
 * Brand Guide v2.0 — gold, night, forest (custom) + amber (warning), red (danger).
 * Keep this list in sync when adding or removing theme color overrides.
 */
export const TAILWIND_PALETTE_OVERRIDE_FAMILIES = [
  'gold',
  'night',
  'forest',
  'amber',
  'red',
] as const

export type TailwindPaletteOverrideFamily = (typeof TAILWIND_PALETTE_OVERRIDE_FAMILIES)[number]

export const TAILWIND_PALETTE_OVERRIDE_FAMILY_SET: ReadonlySet<string> = new Set(
  TAILWIND_PALETTE_OVERRIDE_FAMILIES,
)

export function isTailwindPaletteOverrideFamily(family: string): boolean {
  return TAILWIND_PALETTE_OVERRIDE_FAMILY_SET.has(family)
}
