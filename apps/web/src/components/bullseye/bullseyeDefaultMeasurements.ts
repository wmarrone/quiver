import type { BullseyeMeasurementMaps } from '@quiver/types'

function freqRecord(
  left: Record<number, number>,
  right: Record<number, number>,
): { left: Record<string, number | null>; right: Record<string, number | null> } {
  const leftMap: Record<string, number | null> = {}
  const rightMap: Record<string, number | null> = {}
  for (const freq of [250, 500, 1000, 1500, 2000, 3000, 4000, 6000, 8000]) {
    leftMap[String(freq)] = left[freq] ?? null
    rightMap[String(freq)] = right[freq] ?? null
  }
  return { left: leftMap, right: rightMap }
}

/** Prototype demo values — same seed as API engine fixture. */
export function defaultBullseyeMeasurements(): BullseyeMeasurementMaps {
  return {
    audiogram: freqRecord(
      { 250: 10, 500: 15, 1000: 25, 1500: 30, 2000: 40, 3000: 45, 4000: 55, 6000: 60, 8000: 65 },
      { 250: 15, 500: 20, 1000: 30, 1500: 35, 2000: 45, 3000: 50, 4000: 60, 6000: 65, 8000: 70 },
    ),
    targetRem: freqRecord(
      { 250: 60, 500: 65, 1000: 75, 1500: 80, 2000: 85, 3000: 88, 4000: 90, 6000: 92, 8000: 95 },
      { 250: 60, 500: 65, 1000: 75, 1500: 80, 2000: 85, 3000: 88, 4000: 90, 6000: 92, 8000: 95 },
    ),
    actualRem: freqRecord(
      { 250: 59, 500: 64, 1000: 76, 1500: 78, 2000: 80, 3000: 82, 4000: 82, 6000: 84, 8000: 85 },
      { 250: 58, 500: 60, 1000: 72, 1500: 82, 2000: 88, 3000: 95, 4000: 105, 6000: 95, 8000: 90 },
    ),
  }
}
