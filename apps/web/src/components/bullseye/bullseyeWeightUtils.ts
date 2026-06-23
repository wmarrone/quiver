/** UI displays/edits weights ×100 (e.g. 3.28); API/engine use normalized fractions (e.g. 0.0328). */
export const BULLSEYE_WEIGHT_UI_SCALE = 100

/** Max decimal places when showing/editing UI-scale weights (API weights use up to 5). */
const UI_WEIGHT_DECIMALS = 3
const API_WEIGHT_DECIMALS = 5

export const BULLSEYE_DEFAULT_API_WEIGHTS: Record<string, number> = {
  '250': 0.0328,
  '500': 0.16335,
  '1000': 0.18555,
  '1500': 0.1726,
  '2000': 0.0898,
  '3000': 0.1712,
  '4000': 0.0771,
  '6000': 0.0891,
  '8000': 0.0185,
}

/** Literal UI defaults — avoids float noise from multiplying API weights by 100. */
export const BULLSEYE_DEFAULT_UI_WEIGHTS: Record<string, number> = {
  '250': 3.28,
  '500': 16.335,
  '1000': 18.555,
  '1500': 17.26,
  '2000': 8.98,
  '3000': 17.12,
  '4000': 7.71,
  '6000': 8.91,
  '8000': 1.85,
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

export function toUiWeight(apiWeight: number): number {
  return roundTo(apiWeight * BULLSEYE_WEIGHT_UI_SCALE, UI_WEIGHT_DECIMALS)
}

export function toApiWeight(uiWeight: number): number {
  return roundTo(uiWeight / BULLSEYE_WEIGHT_UI_SCALE, API_WEIGHT_DECIMALS)
}

/** Parse user input into a clean UI-scale weight. */
export function parseUiWeight(raw: string): number {
  if (raw.trim() === '') return 0
  const n = parseFloat(raw)
  if (!Number.isFinite(n)) return 0
  return roundTo(n, UI_WEIGHT_DECIMALS)
}

export function toUiWeights(weights: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, toUiWeight(v)]))
}

export function toApiWeights(weights: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, toApiWeight(v)]))
}
