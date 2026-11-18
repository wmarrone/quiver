'use client'

import { formatAudgConversionSource, formatFrequencyHz, isNoResponseStatus } from './audg-data.js'
import type { PlottedPointHit } from './audiogram-chart-utils.js'

export type AudiogramNearestTooltipProps = {
  hit: PlottedPointHit
  style: { left: number; top: number }
}

export function AudiogramNearestTooltip({ hit, style }: AudiogramNearestTooltipProps) {
  return (
    <div
      className="border-border/50 bg-background pointer-events-none absolute z-10 max-w-[220px] rounded-lg border px-2.5 py-1.5 text-xs shadow-xl"
      style={style}
      role="tooltip"
    >
      <p className="font-medium">{hit.seriesLabel}</p>
      {hit.statusLabel != null ? (
        <p className="text-muted-foreground mt-1">
          {formatFrequencyHz(hit.frequencyHz)} Hz · {hit.statusLabel}
        </p>
      ) : (
        <p className="text-muted-foreground mt-1">
          {formatFrequencyHz(hit.frequencyHz)} Hz · {hit.levelDb} dB HL
        </p>
      )}
      {hit.statusLabel == null && hit.status !== 'Normal' ? (
        <p className="text-muted-foreground mt-0.5">
          Status: {isNoResponseStatus(hit.status) ? 'No response' : hit.status}
        </p>
      ) : null}
      {hit.masked ? <p className="text-muted-foreground mt-0.5">Masked</p> : null}
      {hit.converted === true && hit.conversionSource != null ? (
        <p className="text-muted-foreground mt-0.5">
          Converted from dB SPL ({formatAudgConversionSource(hit.conversionSource)})
        </p>
      ) : null}
    </div>
  )
}
