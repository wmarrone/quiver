export function formatBullseyeFreqLabel(freq: number): string {
  if (freq >= 1000 && freq % 1000 === 0) return `${freq / 1000}k`
  if (freq === 1500) return '1.5k'
  return String(freq)
}

export const BULLSEYE_STANDARD_FREQUENCIES = [
  250, 500, 1000, 1500, 2000, 3000, 4000, 6000, 8000,
] as const
