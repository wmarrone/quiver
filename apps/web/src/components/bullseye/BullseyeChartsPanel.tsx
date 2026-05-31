import { buildAudgFromEarFreqMap } from '@/components/bullseye/bullseyeAudgUtils'
import type { BullseyeComputeResponse, BullseyeMeasurementMaps } from '@quiver/types'
import { AudiogramRemPanel } from '@quiver/core-ui/components/audiogram'
import { BullseyeChart } from '@quiver/core-ui/components/bullseye'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { cn } from '@quiver/core-ui/lib/utils'

type BullseyeChartsPanelProps = {
  /** Raw AUDG measure payload (Viewer) or omit when using measurements. */
  audgData?: unknown
  /** Simulator: build audiogram from entered thresholds. */
  measurements?: BullseyeMeasurementMaps
  result: BullseyeComputeResponse
  isLoading?: boolean
}

export function BullseyeChartsPanel({
  audgData,
  measurements,
  result,
  isLoading = false,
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

  return (
    <div className={cn('grid gap-4 lg:grid-cols-2', isLoading && 'opacity-60')}>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Audiogram & Real-Ear</CardTitle>
        </CardHeader>
        <CardContent>
          {audiogramSource != null ? (
            <AudiogramRemPanel
              audgData={audiogramSource}
              remMeasurements={{
                targetRem: result.measurements.targetRem,
                actualRem: result.measurements.actualRem,
                targetRemUnit: result.targetRemUnit,
                signalLevelDbSpl: result.inputLevelDbSpl,
              }}
            />
          ) : null}
        </CardContent>
      </Card>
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
    </div>
  )
}
