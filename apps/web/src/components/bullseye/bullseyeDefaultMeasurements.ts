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

/** Prototype demo values — REIG-at-65-dB gain scale (Patient KB inspired). */
export function defaultBullseyeMeasurements(): BullseyeMeasurementMaps {
  return {
    audiogram: freqRecord(
      { 250: 10, 500: 15, 1000: 25, 1500: 30, 2000: 40, 3000: 45, 4000: 55, 6000: 60, 8000: 65 },
      { 250: 15, 500: 20, 1000: 30, 1500: 35, 2000: 45, 3000: 50, 4000: 60, 6000: 65, 8000: 70 },
    ),
    targetRem: freqRecord(
      {
        250: 1.5,
        500: 1.5,
        1000: 15.6,
        1500: 20,
        2000: 35.6,
        3000: 38,
        4000: 41.4,
        6000: 32.8,
        8000: 30,
      },
      {
        250: 0.4,
        500: 0.4,
        1000: 13.9,
        1500: 18,
        2000: 34.8,
        3000: 38,
        4000: 40.9,
        6000: 32.2,
        8000: 30,
      },
    ),
    actualRem: freqRecord(
      {
        250: 0.1,
        500: 0.1,
        1000: 6.6,
        1500: 10,
        2000: 10.5,
        3000: 8,
        4000: -3.1,
        6000: 16,
        8000: 14,
      },
      {
        250: 0.8,
        500: 0.8,
        1000: 6.2,
        1500: 12,
        2000: 12,
        3000: 10,
        4000: 1.3,
        6000: 17.2,
        8000: 15,
      },
    ),
  }
}
