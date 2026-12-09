'use client'

import * as React from 'react'

import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { cn } from '@quiver/core-ui/lib/utils'

import {
  hasPlottableAudiogram,
  parseAudgData,
  toChartSeries,
  withheldLevelNote,
  withheldSplRows,
} from './audg-data.js'
import { AudiogramChart } from './audiogram-chart.js'
import { ALL_ON_AUDIOGRAM_DISPLAY_KEY, type AudiogramDisplayKey } from './audiogram-display-key.js'

export type AudiogramDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  data: unknown
  title?: string
  description?: React.ReactNode
  className?: string
  displayKeyPreset?: AudiogramDisplayKey
}

function AudiometerMetadata({ audg }: { audg: NonNullable<ReturnType<typeof parseAudgData>> }) {
  const { audiometer, noahStandardVersion, convertedFromDataStandard } = audg
  if (audiometer == null && noahStandardVersion == null) return null

  const parts: string[] = []
  if (audiometer?.makeModel != null) parts.push(audiometer.makeModel)
  if (audiometer?.serialNumber != null) parts.push(`S/N ${audiometer.serialNumber}`)
  if (audiometer?.lastCalibration != null) {
    const d = new Date(audiometer.lastCalibration)
    parts.push(
      `Cal. ${Number.isNaN(d.getTime()) ? audiometer.lastCalibration : d.toLocaleDateString()}`,
    )
  }

  const convertedCode = convertedFromDataStandard?.trim()
  const standardText =
    convertedCode != null && convertedCode.length > 0 && convertedCode !== noahStandardVersion
      ? `${noahStandardVersion} (converted from ${convertedCode})`
      : noahStandardVersion

  return (
    <dl className="text-muted-foreground space-y-2 text-xs">
      {parts.length > 0 ? (
        <div>
          <dt className="text-foreground font-medium">Audiometer</dt>
          <dd>{parts.join(' · ')}</dd>
        </div>
      ) : null}
      <div>
        <dt className="text-foreground font-medium">Noah standard</dt>
        <dd>{standardText}</dd>
      </div>
    </dl>
  )
}

export function AudiogramDialog({
  open,
  onOpenChange,
  data,
  title = 'Audiogram',
  description,
  className,
  displayKeyPreset = ALL_ON_AUDIOGRAM_DISPLAY_KEY,
}: AudiogramDialogProps) {
  const [showSeverityBands, setShowSeverityBands] = React.useState(false)
  const [viewGeneration, setViewGeneration] = React.useState(0)
  const wasOpen = React.useRef(false)
  React.useEffect(() => {
    if (open && !wasOpen.current) setViewGeneration((generation) => generation + 1)
    wasOpen.current = open
  }, [open])
  const audg = React.useMemo(() => parseAudgData(data), [data])
  const series = React.useMemo(() => (audg != null ? toChartSeries(audg) : []), [audg])
  const caption = audg != null ? withheldLevelNote(audg) : null
  const withheldSpl = React.useMemo(() => (audg != null ? withheldSplRows(audg) : []), [audg])
  const plottable = hasPlottableAudiogram(data)
  const showChart = plottable || caption != null
  const chartKey = React.useMemo(
    () =>
      series
        .map((s) => `${s.key}:${s.points.map((p) => `${p.frequencyHz},${p.levelDb}`).join(';')}`)
        .join('|'),
    [series],
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'flex max-h-[min(94vh,920px)] max-w-[min(96vw,1180px)] flex-col gap-0 overflow-hidden sm:max-w-6xl',
          className,
        )}
      >
        <DialogHeader className="shrink-0">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <DialogTitle>{title}</DialogTitle>
              {description != null ? <DialogDescription>{description}</DialogDescription> : null}
            </div>
            {plottable ? (
              <div className="flex shrink-0 items-center gap-2">
                <Switch
                  id="audiogram-severity-bands"
                  checked={showSeverityBands}
                  onCheckedChange={setShowSeverityBands}
                />
                <Label htmlFor="audiogram-severity-bands" className="text-xs font-normal">
                  Severity bands
                </Label>
              </div>
            ) : null}
          </div>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto py-4">
          {!showChart ? (
            <p className="text-muted-foreground text-sm">
              No valid audiogram threshold data to display.
            </p>
          ) : (
            <AudiogramChart
              key={chartKey}
              audg={audg ?? undefined}
              displayKeyPreset={displayKeyPreset}
              viewGeneration={viewGeneration}
              series={series}
              interactionEnabled={open}
              showSeverityBands={showSeverityBands}
              caption={caption ?? undefined}
              withheldSpl={withheldSpl}
              layout="split"
              keyMode="chart"
              sideFooter={audg != null ? <AudiometerMetadata audg={audg} /> : undefined}
            />
          )}
        </div>
        <DialogFooter className="shrink-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
