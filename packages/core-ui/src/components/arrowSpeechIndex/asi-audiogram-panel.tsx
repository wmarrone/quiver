'use client'

import type { ArrowSpeechIndexConditionKey, ArrowSpeechIndexComputeResponse } from '@quiver/types'
import * as React from 'react'

import {
  ALL_ON_AUDIOGRAM_DISPLAY_KEY,
  AudiogramChart,
  hasPlottableAudiogram,
  parseAudgData,
  withheldLevelNote,
  withheldSplRows,
  type AudiogramDisplayKey,
  type WithheldSplRow,
} from '../audiogram/index.js'
import { Info } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '../ui/popover'
import { cn } from '../../lib/utils'
import { audibleDotFraction, buildCountTheDots } from './asi-count-the-dots.js'

const CONDITION_ORDER: ArrowSpeechIndexConditionKey[] = ['unaided', 'aidedToTarget', 'actualAided']

const CONDITION_LABELS: Record<ArrowSpeechIndexConditionKey, string> = {
  unaided: 'Unaided',
  aidedToTarget: 'Aided to target',
  actualAided: 'Actual aided',
}

export type AsiAudiogramPanelProps = {
  audgData: unknown
  computeResult: ArrowSpeechIndexComputeResponse
  className?: string
  displayKeyPreset?: AudiogramDisplayKey
}

function ConditionAudiogramChart({
  conditionKey,
  computeResult,
  audg,
  displayKeyPreset,
  caption,
  withheldSpl,
}: {
  conditionKey: ArrowSpeechIndexConditionKey
  computeResult: ArrowSpeechIndexComputeResponse
  audg: NonNullable<ReturnType<typeof parseAudgData>>
  displayKeyPreset: AudiogramDisplayKey
  caption?: string
  withheldSpl: WithheldSplRow[]
}) {
  const condition = computeResult.conditions[conditionKey]
  const { dots, thresholdCurve } = React.useMemo(
    () =>
      buildCountTheDots({
        leftBands: condition.perEar.left.bands,
        rightBands: condition.perEar.right.bands,
      }),
    [condition.perEar.left.bands, condition.perEar.right.bands],
  )
  const dotFraction = audibleDotFraction(dots)
  const headlinePercent = condition.binaural.percent

  return (
    <Card>
      <CardHeader className="space-y-1 pb-2">
        <CardTitle className="text-sm font-medium">{CONDITION_LABELS[conditionKey]}</CardTitle>
        {condition.available && headlinePercent != null ? (
          <p className="text-muted-foreground text-xs">
            Count-the-dots:{' '}
            <span className="text-foreground tabular-nums">
              {Math.round(dotFraction * 1000) / 10}%
            </span>{' '}
            audible vs <span className="text-foreground tabular-nums">{headlinePercent}</span>{' '}
            binaural ASI (index)
          </p>
        ) : null}
        <p className="text-muted-foreground text-xs">
          Sound-field thresholds can appear on the chart and are not part of the Arrow Speech Index.
        </p>
        {!condition.available && condition.dataNeededReason != null ? (
          <p className="text-muted-foreground text-xs">{condition.dataNeededReason}</p>
        ) : null}
      </CardHeader>
      <CardContent>
        {condition.available ? (
          <AudiogramChart
            audg={audg}
            displayKeyPreset={displayKeyPreset}
            interactionEnabled={false}
            speechDots={dots}
            speechThresholdCurve={thresholdCurve}
            caption={caption}
            withheldSpl={withheldSpl}
          />
        ) : (
          <p className="text-muted-foreground text-sm">Data needed for this condition.</p>
        )}
      </CardContent>
    </Card>
  )
}

export function AsiAudiogramPanel({
  audgData,
  computeResult,
  className,
  displayKeyPreset = ALL_ON_AUDIOGRAM_DISPLAY_KEY,
}: AsiAudiogramPanelProps) {
  const audg = React.useMemo(() => (audgData != null ? parseAudgData(audgData) : null), [audgData])
  const caption = audg != null ? withheldLevelNote(audg) : null
  const withheldSpl = React.useMemo(() => (audg != null ? withheldSplRows(audg) : []), [audg])
  const plottable = audgData != null && hasPlottableAudiogram(audgData)

  if (!plottable && caption == null) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle className="text-base">Audiogram & speech audibility</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-sm">No threshold points to display.</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1.5">
          <h2 className="text-base font-semibold">Audiogram & speech audibility</h2>
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground focus-visible:outline-ring inline-flex rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2"
                aria-label="About count-the-dots overlay"
              >
                <Info className="size-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80">
              <PopoverHeader>
                <PopoverTitle>Math-based vs printed count-the-dots</PopoverTitle>
                <PopoverDescription className="space-y-2 text-xs leading-relaxed">
                  <span className="block">
                    ANSI S3.5 defines the Speech Intelligibility Index math and band-importance
                    tables — not a fixed picture of dots. The familiar printed count-the-dots chart
                    (Mueller-Killion) is a clinical shortcut: 100 fixed dots, each worth about 1%,
                    laid out for an average conversational speech spectrum.
                  </span>
                  <span className="block">
                    Our overlay is generated from this patient&apos;s computed SII bands and actual
                    thresholds for each condition. Dot placement and color are data-driven, so the
                    chart may look different from the static printed template while still
                    approximating the binaural Arrow Speech Index.
                  </span>
                  <span className="block">
                    SPL is labelled and left off the dB HL chart, and an unrecognised unit is left
                    off and out of the score.
                  </span>
                </PopoverDescription>
              </PopoverHeader>
            </PopoverContent>
          </Popover>
        </div>
        <p className="text-muted-foreground text-xs">
          Standard audiogram (both ears) with better-ear count-the-dots overlay per condition.
        </p>
        <div className="text-muted-foreground flex flex-wrap gap-4 text-xs">
          <span className="flex items-center gap-1">
            <span className="bg-forest-500/80 inline-block size-2 rounded-full" />
            Audible speech energy
          </span>
          <span className="flex items-center gap-1">
            <span className="bg-night-mist-border inline-block size-2 rounded-full" />
            Inaudible / masked
          </span>
          <span className="flex items-center gap-1">
            <span className="border-foreground/45 inline-block h-0 w-4 border-t border-dashed" />
            Better-ear effective threshold
          </span>
        </div>
      </div>
      {plottable && audg != null ? (
        <div className="grid gap-4 xl:grid-cols-3">
          {CONDITION_ORDER.map((conditionKey) => (
            <ConditionAudiogramChart
              key={conditionKey}
              conditionKey={conditionKey}
              computeResult={computeResult}
              audg={audg}
              displayKeyPreset={displayKeyPreset}
              caption={caption ?? undefined}
              withheldSpl={withheldSpl}
            />
          ))}
        </div>
      ) : caption != null ? (
        <p className="text-muted-foreground text-sm">{caption}</p>
      ) : null}
    </div>
  )
}
