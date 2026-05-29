'use client'

import * as React from 'react'

import { cn } from '@quiver/core-ui/lib/utils'

import { hasPlottableAudiogram, parseAudgData, toChartSeries } from './audg-data.js'
import { AudiogramChart } from './audiogram-chart.js'
import { remSeriesFromEarFreqMaps, type EarFreqMapInput } from './rems-data.js'

export type AudiogramRemPanelProps = {
  audgData: unknown
  remMeasurements?: {
    targetRem: EarFreqMapInput
    actualRem: EarFreqMapInput
    targetRemUnit?: 'spl' | 'gain'
    signalLevelDbSpl?: number
  }
  className?: string
  interactionEnabled?: boolean
}

export function AudiogramRemPanel({
  audgData,
  remMeasurements,
  className,
  interactionEnabled = true,
}: AudiogramRemPanelProps) {
  const audg = React.useMemo(() => parseAudgData(audgData), [audgData])
  const series = React.useMemo(() => (audg != null ? toChartSeries(audg) : []), [audg])
  const remSeries = React.useMemo(
    () => (remMeasurements != null ? remSeriesFromEarFreqMaps(remMeasurements) : []),
    [remMeasurements],
  )
  const plottable = hasPlottableAudiogram(audgData) || remSeries.length > 0

  if (!plottable) {
    return <p className="text-muted-foreground text-sm">No audiogram or REM data to display.</p>
  }

  return (
    <div className={cn('w-full', className)}>
      <AudiogramChart
        series={series}
        remSeries={remSeries}
        interactionEnabled={interactionEnabled}
      />
    </div>
  )
}
