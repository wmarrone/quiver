import type { BullseyeEarFreqMap } from '@quiver/types'

/** Build minimal AUDG v1 for the audiogram chart from ear-frequency maps. */
export function buildAudgFromEarFreqMap(audiogram: BullseyeEarFreqMap): unknown {
  const ears: Array<{
    earSide: 'left' | 'right'
    stimulusOutput: 'AC'
    tonePoints: Array<{
      frequencyHz: number
      levelDb: number
      status: string
      masked: boolean
    }>
  }> = []

  for (const earSide of ['left', 'right'] as const) {
    const points = Object.entries(audiogram[earSide])
      .filter(([, v]) => v != null && Number.isFinite(v))
      .map(([freq, levelDb]) => ({
        frequencyHz: Number(freq),
        levelDb: levelDb as number,
        status: 'normal',
        masked: false,
      }))
      .sort((a, b) => a.frequencyHz - b.frequencyHz)
    if (points.length > 0) {
      ears.push({ earSide, stimulusOutput: 'AC', tonePoints: points })
    }
  }

  return { noahStandardVersion: 'simulator', ears }
}
