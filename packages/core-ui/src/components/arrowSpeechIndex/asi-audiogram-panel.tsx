'use client'

import type {
  ArrowSpeechIndexComputeResponse,
  ArrowSpeechIndexConditionKey,
  ArrowSpeechIndexConditionResult,
  ArrowSpeechIndexConditionThresholdPoint,
} from '@quiver/types'
import * as React from 'react'

import {
  AUDIOGRAM_EAR_COLORS,
  AUDIOGRAM_REFERENCE_EAR_COLORS,
  AudiogramChart,
  hasPlottableAudiogram,
  parseAudgData,
  resolvePointSymbol,
  toChartSeries,
  withheldLevelNote,
  withheldSplRows,
  type AudgDataV1,
  type AudiogramChartSeries,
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
}

function buildEarConditionSeries(params: {
  ear: 'left' | 'right'
  conditionKey: ArrowSpeechIndexConditionKey
  points: readonly ArrowSpeechIndexConditionThresholdPoint[]
}): AudiogramChartSeries | null {
  const { ear, conditionKey, points } = params
  if (points.length === 0) return null
  const earLabel = ear === 'left' ? 'Left' : 'Right'
  const suffix =
    conditionKey === 'aidedToTarget'
      ? ' (aided to target)'
      : conditionKey === 'actualAided'
        ? ' (actual aided)'
        : ''
  const symbolKind = resolvePointSymbol({
    earSide: ear,
    stimulusOutput: 'AC',
    masked: false,
  })
  return {
    key: `${ear}-${conditionKey}-condition`,
    label: `${earLabel} AC${suffix}`,
    legendLabel: `${earLabel} AC`,
    earSide: ear,
    stimulusOutput: 'AC',
    hearingInstrumentCondition: conditionKey === 'unaided' ? 'Unaided' : 'Aided',
    color: AUDIOGRAM_EAR_COLORS[ear],
    points: [...points]
      .sort((a, b) => a.frequencyHz - b.frequencyHz)
      .map((pt) => ({
        frequencyHz: pt.frequencyHz,
        levelDb: pt.levelDbHl,
        status: 'Normal',
        masked: false,
        noResponse: false,
        symbolKind,
      })),
  }
}

/**
 * Builds per-condition threshold series for one of the three ASI audiogram cards.
 * - `unaided` uses unaided clinical ears from `audg` (`toChartSeries(..., { condition: 'unaided' })`).
 * - `aidedToTarget` and `actualAided` use that condition's server-computed dB HL thresholds
 *   (or aided clinical ears on `actualAided` when server condition thresholds are absent),
 *   never the raw unaided series as the aided series, plus an optional `(unaided reference)` series.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure series builder for tests and panel
export function buildAsiConditionChartSeries(params: {
  conditionKey: ArrowSpeechIndexConditionKey
  audg: AudgDataV1 | null
  conditionResult?: ArrowSpeechIndexConditionResult
}): AudiogramChartSeries[] {
  const { conditionKey, audg, conditionResult } = params
  const unaidedSeries = audg != null ? toChartSeries(audg, { condition: 'unaided' }) : []

  if (conditionKey === 'unaided') {
    if (unaidedSeries.length > 0) return unaidedSeries
    const serverThresholds = conditionResult?.conditionThresholdsHl
    if (serverThresholds == null) return []
    return (['left', 'right'] as const)
      .map((ear) => buildEarConditionSeries({ ear, conditionKey, points: serverThresholds[ear] }))
      .filter((s): s is AudiogramChartSeries => s != null)
  }

  let conditionSeries: AudiogramChartSeries[] = []
  const serverThresholds = conditionResult?.conditionThresholdsHl
  if (serverThresholds != null) {
    conditionSeries = (['left', 'right'] as const)
      .map((ear) => buildEarConditionSeries({ ear, conditionKey, points: serverThresholds[ear] }))
      .filter((s): s is AudiogramChartSeries => s != null)
  } else if (conditionKey === 'actualAided' && audg != null) {
    conditionSeries = toChartSeries(audg, { condition: 'aided' })
  }

  if (conditionSeries.length === 0) {
    return []
  }

  const unaidedReferenceSeries: AudiogramChartSeries[] = unaidedSeries
    .filter((s) => s.stimulusOutput === 'AC')
    .map((s) => ({
      ...s,
      key: `${s.key}-${conditionKey}-unaided-reference`,
      label: `${s.label} (unaided reference)`,
      legendLabel:
        s.earSide === 'left'
          ? 'Left unaided ref.'
          : s.earSide === 'right'
            ? 'Right unaided ref.'
            : `${s.label} (unaided ref.)`,
      color:
        s.earSide === 'left'
          ? AUDIOGRAM_REFERENCE_EAR_COLORS.left
          : s.earSide === 'right'
            ? AUDIOGRAM_REFERENCE_EAR_COLORS.right
            : '#94a3b8',
      muted: true,
    }))

  return [...conditionSeries, ...unaidedReferenceSeries]
}

function ConditionAudiogramChart({
  conditionKey,
  condition,
  series,
  caption,
  withheldSpl,
}: {
  conditionKey: ArrowSpeechIndexConditionKey
  condition: ArrowSpeechIndexConditionResult
  series: AudiogramChartSeries[]
  caption?: string
  withheldSpl: WithheldSplRow[]
}) {
  const { dots, thresholdCurve } = React.useMemo(
    () => buildCountTheDots({ plotCoordinates: condition.plotCoordinates }),
    [condition.plotCoordinates],
  )
  const dotFraction = audibleDotFraction(dots)
  const headlinePercent = condition.binaural.percent

  return (
    <Card data-asi-condition-card={conditionKey}>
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
            series={series}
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

export function AsiAudiogramPanel({ audgData, computeResult, className }: AsiAudiogramPanelProps) {
  const audg = React.useMemo(() => (audgData != null ? parseAudgData(audgData) : null), [audgData])
  const allSeries = React.useMemo(() => (audg != null ? toChartSeries(audg) : []), [audg])
  const caption = audg != null ? withheldLevelNote(audg) : null
  const withheldSpl = React.useMemo(() => (audg != null ? withheldSplRows(audg) : []), [audg])
  const plottable = audgData != null && hasPlottableAudiogram(audgData)

  const seriesByCondition = React.useMemo(() => {
    const conditions = computeResult?.conditions
    return {
      unaided: buildAsiConditionChartSeries({
        conditionKey: 'unaided',
        audg,
        conditionResult: conditions?.unaided,
      }),
      aidedToTarget: buildAsiConditionChartSeries({
        conditionKey: 'aidedToTarget',
        audg,
        conditionResult: conditions?.aidedToTarget,
      }),
      actualAided: buildAsiConditionChartSeries({
        conditionKey: 'actualAided',
        audg,
        conditionResult: conditions?.actualAided,
      }),
    }
  }, [audg, computeResult?.conditions])

  if ((!plottable || allSeries.length === 0) && caption == null) {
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
                    Our overlay is generated on the server in dB HL from this patient&apos;s
                    computed SII bands and actual thresholds for each condition. Each condition
                    chart&apos;s O/X marks show that condition&apos;s thresholds, and any series
                    labelled as the unaided reference is the clinical unaided series rather than the
                    aided series.
                  </span>
                  <span className="block">
                    Points recorded in dB SPL that match a supported conversion source (device
                    values, ANSI S3.6-2025, or ISO 389-7:2019) are plotted on the dB HL chart at
                    their stored converted level; any SPL point without a supported conversion, or
                    with an unrecognised unit, stays off the dB HL chart and out of the score.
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
      {allSeries.length > 0 && computeResult?.conditions != null ? (
        <div className="grid gap-4 xl:grid-cols-3">
          {CONDITION_ORDER.map((conditionKey) => (
            <ConditionAudiogramChart
              key={conditionKey}
              conditionKey={conditionKey}
              condition={computeResult.conditions[conditionKey]}
              series={seriesByCondition[conditionKey]}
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
