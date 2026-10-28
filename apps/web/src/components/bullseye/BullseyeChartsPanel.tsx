import { buildAudgFromEarFreqMap } from '@/components/bullseye/bullseyeAudgUtils'
import type { BullseyeComputeResponse, BullseyeMeasurementMaps } from '@quiver/types'
import {
  ALL_ON_AUDIOGRAM_DISPLAY_KEY,
  AudiogramChart,
  hasPlottableAudiogram,
  parseAudgData,
  toChartSeries,
  withheldLevelNote,
  withheldSplRows,
  type AudiogramDisplayKey,
} from '@quiver/core-ui/components/audiogram'
import { BullseyeChart } from '@quiver/core-ui/components/bullseye'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { cn } from '@quiver/core-ui/lib/utils'
import * as React from 'react'

type BullseyeChartsPanelProps = {
  /** Raw AUDG measure payload (Viewer) or omit when using measurements. */
  audgData?: unknown
  /** Simulator: build audiogram from entered thresholds. */
  measurements?: BullseyeMeasurementMaps
  result: BullseyeComputeResponse
  isLoading?: boolean
  /** When false, only the audiogram card is shown (preview without a score). */
  showBullseyeChart?: boolean
  displayKeyPreset?: AudiogramDisplayKey
}

export function BullseyeChartsPanel({
  audgData,
  measurements,
  result,
  isLoading = false,
  showBullseyeChart = true,
  displayKeyPreset = ALL_ON_AUDIOGRAM_DISPLAY_KEY,
}: BullseyeChartsPanelProps) {
  const highlight =
    result.highlight.bandId != null && result.highlight.sign != null
      ? {
          bandId: result.highlight.bandId,
          sign: result.highlight.sign,
          ring: result.highlight.ring,
        }
      : null

  const audiogramSource =
    audgData ?? (measurements != null ? buildAudgFromEarFreqMap(measurements.audiogram) : null)

  const audg = React.useMemo(
    () => (audiogramSource != null ? parseAudgData(audiogramSource) : null),
    [audiogramSource],
  )
  const series = React.useMemo(() => (audg != null ? toChartSeries(audg) : []), [audg])
  const caption = audg != null ? withheldLevelNote(audg) : null
  const withheldSpl = React.useMemo(() => (audg != null ? withheldSplRows(audg) : []), [audg])
  const plottable = audiogramSource != null && hasPlottableAudiogram(audiogramSource)
  const showAudiogram = plottable || caption != null

  return (
    <div
      className={cn(
        'grid gap-4',
        showBullseyeChart ? 'lg:grid-cols-2' : 'max-w-xl',
        isLoading && 'opacity-60',
      )}
    >
      {showBullseyeChart ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Bullseye</CardTitle>
          </CardHeader>
          <CardContent className="flex justify-center">
            <BullseyeChart
              rings={result.chart.rings}
              breakpoints={result.chart.breakpoints}
              highlight={highlight}
              className="h-[400px] w-full max-w-[400px]"
            />
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Audiogram</CardTitle>
        </CardHeader>
        <CardContent>
          {showAudiogram ? (
            <AudiogramChart
              audg={audg ?? undefined}
              displayKeyPreset={displayKeyPreset}
              series={series}
              caption={caption ?? undefined}
              withheldSpl={withheldSpl}
            />
          ) : (
            <p className="text-muted-foreground text-sm">No threshold points to display.</p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
