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
import { cn } from '@quiver/core-ui/lib/utils'

import { hasPlottableAudiogram, parseAudgData, toChartSeries } from './audg-data.js'
import { AudiogramChart } from './audiogram-chart.js'

export type AudiogramDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  data: unknown
  title?: string
  description?: React.ReactNode
  className?: string
}

function AudiometerMetadata({ audg }: { audg: NonNullable<ReturnType<typeof parseAudgData>> }) {
  const { audiometer, noahStandardVersion } = audg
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

  return (
    <dl className="text-muted-foreground mt-3 grid gap-1 text-xs sm:grid-cols-2">
      {parts.length > 0 ? (
        <div>
          <dt className="text-foreground font-medium">Audiometer</dt>
          <dd>{parts.join(' · ')}</dd>
        </div>
      ) : null}
      <div>
        <dt className="text-foreground font-medium">Noah standard</dt>
        <dd>{noahStandardVersion}</dd>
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
}: AudiogramDialogProps) {
  const audg = React.useMemo(() => parseAudgData(data), [data])
  const series = React.useMemo(() => (audg != null ? toChartSeries(audg) : []), [audg])
  const plottable = hasPlottableAudiogram(data)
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
          'flex max-h-[min(92vh,800px)] max-w-2xl flex-col gap-0 overflow-hidden sm:max-w-3xl',
          className,
        )}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>{title}</DialogTitle>
          {description != null ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto py-4">
          {!plottable ? (
            <p className="text-muted-foreground text-sm">
              No valid audiogram threshold data to display.
            </p>
          ) : (
            <>
              <AudiogramChart key={chartKey} series={series} />
              {audg != null ? <AudiometerMetadata audg={audg} /> : null}
            </>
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
