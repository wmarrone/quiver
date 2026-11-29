'use client'

import type {
  ArrowSpeechIndexComputeResponse,
  ArrowSpeechIndexConditionKey,
  ArrowSpeechIndexConditionResult,
  ArrowSpeechIndexConditionThresholdPoint,
} from '@quiver/types'
import * as React from 'react'

import {
  ALL_ON_AUDIOGRAM_DISPLAY_KEY,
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

/**
 * One ear's server-computed condition thresholds as a chart series.
 * `simulated` draws them as the muted gray overlay (the hearing-aid simulation on the aided
 * charts); otherwise they use the red/blue ear colors (the actual audiogram).
 */
function buildEarConditionSeries(params: {
  ear: 'left' | 'right'
  conditionKey: ArrowSpeechIndexConditionKey
  points: readonly ArrowSpeechIndexConditionThresholdPoint[]
  simulated?: boolean
}): AudiogramChartSeries | null {
  const { ear, conditionKey, points, simulated = false } = params
  if (points.length === 0) return null
  const earLabel = ear === 'left' ? 'Left' : 'Right'
  const suffix =
    conditionKey === 'aidedToTarget'
      ? ' (aided to target, simulated)'
      : conditionKey === 'actualAided'
        ? ' (actual aided, simulated)'
        : ''
  const symbolKind = resolvePointSymbol({
    earSide: ear,
    stimulusOutput: 'AC',
    masked: false,
  })
  return {
    key: `${ear}-${conditionKey}-condition`,
    label: `${earLabel} AC${suffix}`,
    legendLabel: simulated ? `${earLabel} aided sim.` : `${earLabel} AC`,
    earSide: ear,
    stimulusOutput: 'AC',
    hearingInstrumentCondition: conditionKey === 'unaided' ? 'Unaided' : 'Aided',
    color: simulated ? AUDIOGRAM_REFERENCE_EAR_COLORS[ear] : AUDIOGRAM_EAR_COLORS[ear],
    muted: simulated || undefined,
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
 * - Every chart draws the actual audiogram air-conduction thresholds from `audg` in the
 *   red/blue ear colors (`toChartSeries(..., { condition: 'unaided' })`).
 * - `aidedToTarget` and `actualAided` additionally draw a gray, muted series that simulates the
 *   air-conduction thresholds as they would be with that condition's hearing-aid assistance:
 *   the condition's server-computed dB HL thresholds (or aided clinical ears on `actualAided`
 *   when server condition thresholds are absent).
 * - The colored series is never replaced by the simulation. When `audg` has no unaided air
 *   conduction, only the gray simulation is returned.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure series builder for tests and panel
export function buildAsiConditionChartSeries(params: {
  conditionKey: ArrowSpeechIndexConditionKey
  audg: AudgDataV1 | null
  conditionResult?: ArrowSpeechIndexConditionResult
  /**
   * Whether the unaided chart may fall back to the server thresholds when `audg` has no unaided
   * series. The panel turns this off when the display key hid the audiogram's own series, so a
   * hidden series does not reappear from the server values.
   */
  allowServerFallback?: boolean
}): AudiogramChartSeries[] {
  const { conditionKey, audg, conditionResult, allowServerFallback = true } = params
  const unaidedSeries = audg != null ? toChartSeries(audg, { condition: 'unaided' }) : []

  if (conditionKey === 'unaided') {
    if (unaidedSeries.length > 0 || !allowServerFallback) return unaidedSeries
    const serverThresholds = conditionResult?.conditionThresholdsHl
    if (serverThresholds == null) return []
    return (['left', 'right'] as const)
      .map((ear) => buildEarConditionSeries({ ear, conditionKey, points: serverThresholds[ear] }))
      .filter((s): s is AudiogramChartSeries => s != null)
  }

  // Actual audiogram: air conduction only, red/blue, on every chart.
  const actualAudiogramSeries = unaidedSeries.filter((s) => s.stimulusOutput === 'AC')

  // Gray simulation of the thresholds with this condition's hearing-aid assistance.
  let simulatedSeries: AudiogramChartSeries[] = []
  const serverThresholds = conditionResult?.conditionThresholdsHl
  if (serverThresholds != null) {
    simulatedSeries = (['left', 'right'] as const)
      .map((ear) =>
        buildEarConditionSeries({
          ear,
          conditionKey,
          points: serverThresholds[ear],
          simulated: true,
        }),
      )
      .filter((s): s is AudiogramChartSeries => s != null)
  } else if (conditionKey === 'actualAided' && audg != null) {
    simulatedSeries = toChartSeries(audg, { condition: 'aided' }).map(toSimulatedSeries)
  }

  return [...actualAudiogramSeries, ...simulatedSeries]
}

/** Restyles a colored clinical series as the gray, muted aided-simulation overlay. */
function toSimulatedSeries(s: AudiogramChartSeries): AudiogramChartSeries {
  const earLabel = s.earSide === 'left' ? 'Left' : s.earSide === 'right' ? 'Right' : null
  return {
    ...s,
    key: `${s.key}-simulated`,
    label: `${s.label} (simulated)`,
    legendLabel: earLabel != null ? `${earLabel} aided sim.` : `${s.label} (aided sim.)`,
    color:
      s.earSide === 'left'
        ? AUDIOGRAM_REFERENCE_EAR_COLORS.left
        : s.earSide === 'right'
          ? AUDIOGRAM_REFERENCE_EAR_COLORS.right
          : '#94a3b8',
    muted: true,
  }
}

function ConditionAudiogramChart({
  conditionKey,
  condition,
  audg,
  displayKeyPreset,
  caption,
  withheldSpl,
}: {
  conditionKey: ArrowSpeechIndexConditionKey
  condition: ArrowSpeechIndexConditionResult
  audg: NonNullable<ReturnType<typeof parseAudgData>>
  displayKeyPreset: AudiogramDisplayKey
  caption?: string
  withheldSpl: WithheldSplRow[]
}) {
  const { dots, thresholdCurve } = React.useMemo(
    () => buildCountTheDots({ plotCoordinates: condition.plotCoordinates }),
    [condition.plotCoordinates],
  )
  const hasClinicalUnaided = React.useMemo(
    () => toChartSeries(audg, { condition: 'unaided' }).length > 0,
    [audg],
  )
  const buildThresholdSeries = React.useCallback(
    (displayed: AudgDataV1) =>
      buildAsiConditionChartSeries({
        conditionKey,
        audg: displayed,
        conditionResult: condition,
        allowServerFallback: !hasClinicalUnaided,
      }),
    [conditionKey, condition, hasClinicalUnaided],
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
            audg={audg}
            buildThresholdSeries={buildThresholdSeries}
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
                    Our overlay is generated on the server in dB HL from this patient&apos;s
                    computed SII bands and actual thresholds for each condition. On every chart the
                    red and blue O/X marks are the patient&apos;s actual audiogram. On the aided
                    charts, the gray marks are a simulation of those air-conduction thresholds with
                    that condition&apos;s hearing-aid assistance.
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
      {plottable && audg != null && computeResult?.conditions != null ? (
        <div className="grid gap-4 xl:grid-cols-3">
          {CONDITION_ORDER.map((conditionKey) => (
            <ConditionAudiogramChart
              key={conditionKey}
              conditionKey={conditionKey}
              condition={computeResult.conditions[conditionKey]}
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
