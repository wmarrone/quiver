'use client'

import { DefaultZIndexes, ReferenceLine } from 'recharts'

import {
  AUDIOGRAM_DB_HL_TICKS,
  AUDIOGRAM_FREQUENCY_INTER_OCTAVE_TICKS_HZ,
  AUDIOGRAM_FREQUENCY_OCTAVE_TICKS_HZ,
} from './audg-data.js'

const FREQ_AXIS_ID = 'audiogram-frequency'
const DB_AXIS_ID = 'audiogram-intensity'

const GRID_STROKE = '#888888'
const GRID_OPACITY = 0.5
const ZERO_DB_STROKE = '#555555'
const ZERO_DB_OPACITY = 0.7

export type AudiogramGridProps = {
  octaveTicks?: readonly number[]
  interOctaveTicks?: readonly number[]
}

/**
 * Clinical grid via ReferenceLine (after axes mount). CartesianGrid coordinate
 * generators failed silently because Recharts 3 scales use `.map()`, not `scale(value)`.
 */
export function AudiogramGrid({
  octaveTicks = AUDIOGRAM_FREQUENCY_OCTAVE_TICKS_HZ,
  interOctaveTicks = AUDIOGRAM_FREQUENCY_INTER_OCTAVE_TICKS_HZ,
}: AudiogramGridProps = {}) {
  const verticalFrequenciesHz = [...octaveTicks, ...interOctaveTicks]
  const interOctaveSet = new Set<number>(interOctaveTicks)
  return (
    <>
      {AUDIOGRAM_DB_HL_TICKS.map((db) => (
        <ReferenceLine
          key={`h-${db}`}
          y={db}
          xAxisId={FREQ_AXIS_ID}
          yAxisId={DB_AXIS_ID}
          zIndex={DefaultZIndexes.grid}
          stroke={db === 0 ? ZERO_DB_STROKE : GRID_STROKE}
          strokeOpacity={db === 0 ? ZERO_DB_OPACITY : GRID_OPACITY}
          strokeWidth={db === 0 ? 1.5 : 1}
          ifOverflow="extendDomain"
        />
      ))}
      {verticalFrequenciesHz.map((hz) => {
        const interOctave = interOctaveSet.has(hz)
        return (
          <ReferenceLine
            key={`v-${hz}`}
            x={hz}
            xAxisId={FREQ_AXIS_ID}
            yAxisId={DB_AXIS_ID}
            zIndex={DefaultZIndexes.grid}
            stroke={GRID_STROKE}
            strokeOpacity={GRID_OPACITY}
            strokeWidth={1}
            strokeDasharray={interOctave ? '4 4' : undefined}
            ifOverflow="extendDomain"
          />
        )
      })}
    </>
  )
}
