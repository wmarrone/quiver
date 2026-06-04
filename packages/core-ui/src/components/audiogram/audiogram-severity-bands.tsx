'use client'

import { ReferenceArea } from 'recharts'

import { AUDIOGRAM_SEVERITY_BANDS } from './audg-data.js'

const FREQ_AXIS_ID = 'audiogram-frequency'
const DB_AXIS_ID = 'audiogram-intensity'

export function AudiogramSeverityBands() {
  return (
    <>
      {AUDIOGRAM_SEVERITY_BANDS.map((band) => (
        <ReferenceArea
          key={band.label}
          xAxisId={FREQ_AXIS_ID}
          yAxisId={DB_AXIS_ID}
          y1={band.y1}
          y2={band.y2}
          fill={band.fill}
          fillOpacity={band.fillOpacity}
          ifOverflow="extendDomain"
        />
      ))}
    </>
  )
}
