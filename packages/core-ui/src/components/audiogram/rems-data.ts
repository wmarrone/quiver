import { z } from 'zod'

import { AUDIOGRAM_EAR_COLORS } from './audg-data.js'

const remsPointV1Schema = z.object({ frequencyHz: z.number(), levelDb: z.number() })

const remsCurveV1Schema = z.object({
  kind: z.enum(['aided', 'unaided', 'occluded', 'insertion', 'other']),
  points: z.array(remsPointV1Schema),
  signalLevelDbSpl: z.number().optional(),
  measurementConditions: z.record(z.string(), z.unknown()).optional(),
})

export const remsDataV1Schema = z.object({
  noahStandardVersion: z.string(),
  earSide: z.enum(['left', 'right', 'unknown']),
  /** @deprecated legacy alias for targetGains */
  targets: z.array(remsPointV1Schema).optional(),
  targetGains: z.array(remsPointV1Schema).optional(),
  targetSpl: z.array(remsPointV1Schema).optional(),
  signalLevelDbSpl: z.number().optional(),
  targetMode: z.enum(['spl', 'gain']).optional(),
  curves: z.array(remsCurveV1Schema),
  measurementConditions: z.record(z.string(), z.unknown()).optional(),
})

export type RemsDataV1 = z.infer<typeof remsDataV1Schema>

export type RemChartPoint = {
  frequencyHz: number
  levelDb: number
}

export type RemValueUnit = 'spl' | 'gain'

export type RemChartSeries = {
  key: string
  label: string
  earSide: 'left' | 'right' | 'unknown'
  lineStyle: 'solid' | 'dashed'
  kind: 'target' | 'aided' | 'unaided' | 'occluded' | 'insertion' | 'other'
  color: string
  points: RemChartPoint[]
  showSymbols?: boolean
  valueUnit?: RemValueUnit
}

export const REM_SPL_DOMAIN: [number, number] = [0, 130]
export const REM_GAIN_DOMAIN: [number, number] = [0, 60]

const REM_KIND_LABELS: Record<RemChartSeries['kind'], string> = {
  target: 'Target',
  aided: 'Actual REM',
  unaided: 'Unaided',
  occluded: 'Occluded',
  insertion: 'Insertion',
  other: 'REM',
}

function remColor(earSide: RemChartSeries['earSide'], kind: RemChartSeries['kind']): string {
  const base =
    earSide === 'left'
      ? AUDIOGRAM_EAR_COLORS.left
      : earSide === 'right'
        ? AUDIOGRAM_EAR_COLORS.right
        : '#64748b'
  return kind === 'target' ? base : base
}

function earLabelSuffix(ear: RemChartSeries['earSide']): string {
  return ear === 'unknown' ? '' : ` ${ear.charAt(0).toUpperCase()}${ear.slice(1)}`
}

function signalLevelSuffix(level: number | undefined): string {
  return level != null ? ` (${level} dB SPL)` : ''
}

function legacyTargetGains(rems: RemsDataV1): RemsDataV1['targetGains'] {
  if (rems.targetGains != null && rems.targetGains.length > 0) return rems.targetGains
  return rems.targets
}

function curveLabel(
  kind: RemChartSeries['kind'],
  ear: RemChartSeries['earSide'],
  signalLevelDbSpl: number | undefined,
): string {
  const base = REM_KIND_LABELS[kind]
  if (kind === 'target') {
    return `${base}${signalLevelSuffix(signalLevelDbSpl)}${earLabelSuffix(ear)}`.trim()
  }
  if (kind === 'aided' || kind === 'insertion') {
    return `${base}${signalLevelSuffix(signalLevelDbSpl)}${earLabelSuffix(ear)}`.trim()
  }
  return `${base}${earLabelSuffix(ear)}`.trim()
}

export function parseRemsData(data: unknown): RemsDataV1 | null {
  const parsed = remsDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

export function hasPlottableRems(data: unknown): boolean {
  const rems = parseRemsData(data)
  if (rems == null) return false
  const targetCount =
    (rems.targetSpl?.length ?? 0) + (rems.targetGains?.length ?? 0) + (rems.targets?.length ?? 0)
  const curveCount = rems.curves.reduce((n, c) => n + c.points.length, 0)
  return targetCount + curveCount > 0
}

export function toRemChartSeries(rems: RemsDataV1): RemChartSeries[] {
  const series: RemChartSeries[] = []
  const ear = rems.earSide
  const targetMode = rems.targetMode ?? (rems.targetSpl != null ? 'spl' : 'gain')

  for (const curve of rems.curves) {
    if (curve.points.length === 0) continue
    series.push({
      key: `rem-${curve.kind}-${curve.signalLevelDbSpl ?? 'na'}-${ear}-${series.length}`,
      label: curveLabel(curve.kind, ear, curve.signalLevelDbSpl),
      earSide: ear,
      lineStyle: 'solid',
      kind: curve.kind,
      color: remColor(ear, curve.kind),
      points: [...curve.points].sort((a, b) => a.frequencyHz - b.frequencyHz),
      showSymbols: true,
      valueUnit: 'spl',
    })
  }

  if (targetMode === 'spl' && rems.targetSpl != null && rems.targetSpl.length > 0) {
    series.push({
      key: `rem-target-spl-${ear}`,
      label: curveLabel('target', ear, rems.signalLevelDbSpl),
      earSide: ear,
      lineStyle: 'dashed',
      kind: 'target',
      color: remColor(ear, 'target'),
      points: [...rems.targetSpl].sort((a, b) => a.frequencyHz - b.frequencyHz),
      showSymbols: false,
      valueUnit: 'spl',
    })
  } else {
    const gains = legacyTargetGains(rems)
    if (gains != null && gains.length > 0) {
      series.push({
        key: `rem-target-gain-${ear}`,
        label:
          `Target REIG${signalLevelSuffix(rems.signalLevelDbSpl)}${earLabelSuffix(ear)}`.trim(),
        earSide: ear,
        lineStyle: 'dashed',
        kind: 'target',
        color: remColor(ear, 'target'),
        points: [...gains].sort((a, b) => a.frequencyHz - b.frequencyHz),
        showSymbols: false,
        valueUnit: 'gain',
      })
    }
  }

  return series
}

export type EarFreqMapInput = {
  left: Record<string, number | null>
  right: Record<string, number | null>
}

function remSeriesForEar(
  ear: 'left' | 'right',
  targetRem: Record<string, number | null>,
  actualRem: Record<string, number | null>,
  options?: {
    targetRemUnit?: RemValueUnit
    signalLevelDbSpl?: number
  },
): RemChartSeries[] {
  const series: RemChartSeries[] = []
  const levelLabel = options?.signalLevelDbSpl
  const targetUnit = options?.targetRemUnit ?? 'spl'
  const targetLabel =
    targetUnit === 'gain'
      ? `Target REIG${signalLevelSuffix(levelLabel)} ${ear.charAt(0).toUpperCase()}${ear.slice(1)}`
      : `Target SPL${signalLevelSuffix(levelLabel)} ${ear.charAt(0).toUpperCase()}${ear.slice(1)}`

  const actualPoints = Object.entries(actualRem)
    .filter(([, v]) => v != null)
    .map(([freq, levelDb]) => ({ frequencyHz: Number(freq), levelDb: levelDb as number }))
    .sort((a, b) => a.frequencyHz - b.frequencyHz)
  if (actualPoints.length > 0) {
    series.push({
      key: `bullseye-actual-${ear}`,
      label: `Actual REM${signalLevelSuffix(levelLabel)} ${ear.charAt(0).toUpperCase()}${ear.slice(1)}`,
      earSide: ear,
      lineStyle: 'solid',
      kind: 'aided',
      color: remColor(ear, 'aided'),
      points: actualPoints,
      showSymbols: true,
      valueUnit: 'spl',
    })
  }

  const targetPoints = Object.entries(targetRem)
    .filter(([, v]) => v != null)
    .map(([freq, levelDb]) => ({ frequencyHz: Number(freq), levelDb: levelDb as number }))
    .sort((a, b) => a.frequencyHz - b.frequencyHz)
  if (targetPoints.length > 0) {
    series.push({
      key: `bullseye-target-${ear}`,
      label: targetLabel,
      earSide: ear,
      lineStyle: 'dashed',
      kind: 'target',
      color: remColor(ear, 'target'),
      points: targetPoints,
      showSymbols: false,
      valueUnit: targetUnit,
    })
  }

  return series
}

/** Build REM chart series from API bullseye measurement maps. */
export function remSeriesFromEarFreqMaps(maps: {
  targetRem: EarFreqMapInput
  actualRem: EarFreqMapInput
  targetRemUnit?: RemValueUnit
  signalLevelDbSpl?: number
}): RemChartSeries[] {
  const options = {
    targetRemUnit: maps.targetRemUnit,
    signalLevelDbSpl: maps.signalLevelDbSpl,
  }
  return [
    ...remSeriesForEar('left', maps.targetRem.left, maps.actualRem.left, options),
    ...remSeriesForEar('right', maps.targetRem.right, maps.actualRem.right, options),
  ]
}
