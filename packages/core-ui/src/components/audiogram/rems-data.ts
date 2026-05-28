import { z } from 'zod'

import { AUDIOGRAM_EAR_COLORS } from './audg-data.js'

export const remsDataV1Schema = z.object({
  noahStandardVersion: z.string(),
  earSide: z.enum(['left', 'right', 'unknown']),
  targets: z.array(z.object({ frequencyHz: z.number(), levelDb: z.number() })).optional(),
  curves: z.array(
    z.object({
      kind: z.enum(['aided', 'unaided', 'occluded', 'insertion', 'other']),
      points: z.array(z.object({ frequencyHz: z.number(), levelDb: z.number() })),
    }),
  ),
})

export type RemsDataV1 = z.infer<typeof remsDataV1Schema>

export type RemChartPoint = {
  frequencyHz: number
  levelDb: number
}

export type RemChartSeries = {
  key: string
  label: string
  earSide: 'left' | 'right' | 'unknown'
  lineStyle: 'solid' | 'dashed'
  kind: 'target' | 'aided' | 'unaided' | 'occluded' | 'insertion' | 'other'
  color: string
  points: RemChartPoint[]
  showSymbols?: boolean
}

export const REM_SPL_DOMAIN: [number, number] = [0, 130]

const REM_KIND_LABELS: Record<RemChartSeries['kind'], string> = {
  target: 'Target',
  aided: 'Actual REM',
  unaided: 'Unaided',
  occluded: 'Occluded',
  insertion: 'Insertion',
  other: 'REM',
}

export function parseRemsData(data: unknown): RemsDataV1 | null {
  const parsed = remsDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

export function hasPlottableRems(data: unknown): boolean {
  const rems = parseRemsData(data)
  if (rems == null) return false
  const targetCount = rems.targets?.length ?? 0
  const curveCount = rems.curves.reduce((n, c) => n + c.points.length, 0)
  return targetCount + curveCount > 0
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

export function toRemChartSeries(rems: RemsDataV1): RemChartSeries[] {
  const series: RemChartSeries[] = []
  const ear = rems.earSide

  for (const curve of rems.curves) {
    if (curve.points.length === 0) continue
    series.push({
      key: `rem-${curve.kind}-${ear}-${series.length}`,
      label:
        `${REM_KIND_LABELS[curve.kind]} ${ear === 'unknown' ? '' : ear.charAt(0).toUpperCase() + ear.slice(1)}`.trim(),
      earSide: ear,
      lineStyle: 'solid',
      kind: curve.kind,
      color: remColor(ear, curve.kind),
      points: [...curve.points].sort((a, b) => a.frequencyHz - b.frequencyHz),
      showSymbols: true,
    })
  }

  if (rems.targets != null && rems.targets.length > 0) {
    series.push({
      key: `rem-target-${ear}`,
      label:
        `${REM_KIND_LABELS.target} ${ear === 'unknown' ? '' : ear.charAt(0).toUpperCase() + ear.slice(1)}`.trim(),
      earSide: ear,
      lineStyle: 'dashed',
      kind: 'target',
      color: remColor(ear, 'target'),
      points: [...rems.targets].sort((a, b) => a.frequencyHz - b.frequencyHz),
      showSymbols: false,
    })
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
): RemChartSeries[] {
  const series: RemChartSeries[] = []

  const actualPoints = Object.entries(actualRem)
    .filter(([, v]) => v != null)
    .map(([freq, levelDb]) => ({ frequencyHz: Number(freq), levelDb: levelDb as number }))
    .sort((a, b) => a.frequencyHz - b.frequencyHz)
  if (actualPoints.length > 0) {
    series.push({
      key: `bullseye-actual-${ear}`,
      label: `Actual REM ${ear.charAt(0).toUpperCase() + ear.slice(1)}`,
      earSide: ear,
      lineStyle: 'solid',
      kind: 'aided',
      color: remColor(ear, 'aided'),
      points: actualPoints,
      showSymbols: true,
    })
  }

  const targetPoints = Object.entries(targetRem)
    .filter(([, v]) => v != null)
    .map(([freq, levelDb]) => ({ frequencyHz: Number(freq), levelDb: levelDb as number }))
    .sort((a, b) => a.frequencyHz - b.frequencyHz)
  if (targetPoints.length > 0) {
    series.push({
      key: `bullseye-target-${ear}`,
      label: `Target ${ear.charAt(0).toUpperCase() + ear.slice(1)}`,
      earSide: ear,
      lineStyle: 'dashed',
      kind: 'target',
      color: remColor(ear, 'target'),
      points: targetPoints,
      showSymbols: false,
    })
  }

  return series
}

/** Build REM chart series from API bullseye measurement maps. */
export function remSeriesFromEarFreqMaps(maps: {
  targetRem: EarFreqMapInput
  actualRem: EarFreqMapInput
}): RemChartSeries[] {
  return [
    ...remSeriesForEar('left', maps.targetRem.left, maps.actualRem.left),
    ...remSeriesForEar('right', maps.targetRem.right, maps.actualRem.right),
  ]
}
