/**
 * Scenario swatch / chart-series palette.
 *
 * Mixes brand theme tokens with a few mid-saturation hues so scenarios stay
 * visually distinct (the full `--chart-*` set clusters too many golds/ambers).
 * Any valid CSS color works here — theme vars, oklch, or hex.
 */
export const ARCHIMEDES_SCENARIO_COLORS = [
  'var(--forest)', // Green Suede
  'var(--gold)', // Golden Treasure (one gold only)
  'var(--destructive)', // Danger red
  'var(--night-steel)', // Steel blue
  'var(--warning)', // Amber (one warm accent)
  'oklch(0.55 0.14 250)', // Cobalt blue
  'oklch(0.58 0.14 320)', // Violet
  'oklch(0.62 0.16 15)', // Rose
  'oklch(0.58 0.11 200)', // Teal
  'oklch(0.45 0.08 265)', // Deep slate (nightfall-adjacent)
] as const
