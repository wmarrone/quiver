'use client'

import { DefaultZIndexes, useXAxisScale, useYAxisScale, ZIndexLayer } from 'recharts'

import {
  AUDIOGRAM_DB_HL_DOMAIN,
  formatFrequencyHz,
  type AudiogramChartSeries,
} from './audg-data.js'
import {
  AUDIOGRAM_DB_AXIS_ID,
  AUDIOGRAM_FREQ_AXIS_ID,
  AUDIOGRAM_STATUS_STRIP_ROW_HEIGHT_PX,
  audiogramNoResponseArrowEar,
  audiogramSymbolAnchorX,
  findCoincidentLeftRightKeys,
  thresholdPointOverlapOffsetPx,
} from './audiogram-chart-utils.js'
import type {
  AudiogramStatusMarkerLayout,
  AudiogramStatusSummaryGroup,
} from './audiogram-status-markers.js'
import { AudiogramNoResponseArrow, AudiogramSymbol } from './audiogram-symbols.js'

function thresholdSegmentKey(f1: number, db1: number, f2: number, db2: number): string {
  return `${f1}:${db1}->${f2}:${db2}`
}

type ThresholdSegment = {
  key: string
  segKey: string
  seriesKey: string
  earSide: AudiogramChartSeries['earSide']
  color: string
  muted: boolean
  isAdditionalMasking: boolean
  f1: number
  db1: number
  f2: number
  db2: number
}

function collectThresholdSegments(series: AudiogramChartSeries[]): {
  segments: ThresholdSegment[]
  overlappingLeftRight: Set<string>
} {
  const segments: ThresholdSegment[] = []

  for (const s of series) {
    const color = typeof s.color === 'string' ? s.color : '#000000'
    let prev: { frequencyHz: number; levelDb: number } | null = null
    for (const p of s.points) {
      if (p.symbolKind === 'status_marker' || p.levelDb == null || p.noResponse) {
        prev = null
        continue
      }
      if (!Number.isFinite(p.frequencyHz) || p.frequencyHz <= 0) {
        prev = null
        continue
      }
      if (prev != null) {
        const segKey = thresholdSegmentKey(prev.frequencyHz, prev.levelDb, p.frequencyHz, p.levelDb)
        segments.push({
          key: `${s.key}-${prev.frequencyHz}-${p.frequencyHz}`,
          segKey,
          seriesKey: s.key,
          earSide: s.earSide,
          color,
          muted: Boolean(s.muted),
          isAdditionalMasking: Boolean(s.isAdditionalMasking),
          f1: prev.frequencyHz,
          db1: prev.levelDb,
          f2: p.frequencyHz,
          db2: p.levelDb,
        })
      }
      prev = { frequencyHz: p.frequencyHz, levelDb: p.levelDb }
    }
  }

  const overlappingLeftRight = findCoincidentLeftRightKeys(
    segments.map((seg) => ({ earSide: seg.earSide, keys: [seg.segKey] })),
  )
  return { segments, overlappingLeftRight }
}

/**
 * Draws threshold connecting segments while breaking lines across NoResponse and status points,
 * and dashes coincident Left segments so overlapping Right/Left lines both remain visible.
 */
export function AudiogramThresholdLinesLayer({ series }: { series: AudiogramChartSeries[] }) {
  const xScale = useXAxisScale(AUDIOGRAM_FREQ_AXIS_ID)
  const yScale = useYAxisScale(AUDIOGRAM_DB_AXIS_ID)
  if (xScale == null || yScale == null) return null
  const { segments, overlappingLeftRight } = collectThresholdSegments(series)
  if (segments.length === 0) return null

  const solidSegments: ThresholdSegment[] = []
  const dashedSegments: ThresholdSegment[] = []
  for (const seg of segments) {
    if (seg.earSide === 'left' && overlappingLeftRight.has(seg.segKey)) {
      dashedSegments.push(seg)
    } else {
      solidSegments.push(seg)
    }
  }
  const orderedSegments = [...solidSegments, ...dashedSegments]

  return (
    <ZIndexLayer zIndex={DefaultZIndexes.bar}>
      <g aria-hidden className="audiogram-threshold-lines">
        {orderedSegments.map((seg) => {
          const x1 = xScale(seg.f1)
          const y1 = yScale(seg.db1)
          const x2 = xScale(seg.f2)
          const y2 = yScale(seg.db2)
          if (
            typeof x1 !== 'number' ||
            typeof y1 !== 'number' ||
            typeof x2 !== 'number' ||
            typeof y2 !== 'number' ||
            !Number.isFinite(x1) ||
            !Number.isFinite(y1) ||
            !Number.isFinite(x2) ||
            !Number.isFinite(y2)
          ) {
            return null
          }
          const overlapDashed = seg.earSide === 'left' && overlappingLeftRight.has(seg.segKey)
          const dashArray = overlapDashed ? '5 5' : seg.isAdditionalMasking ? '3 3' : undefined
          return (
            <line
              key={seg.key}
              data-threshold-segment={seg.seriesKey}
              data-overlap-dashed={overlapDashed ? 'true' : undefined}
              data-additional-masked={seg.isAdditionalMasking ? 'true' : undefined}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={seg.color}
              strokeOpacity={seg.muted ? 0.55 : 1}
              strokeWidth={seg.muted ? 1.25 : 2}
              strokeDasharray={dashArray}
            />
          )
        })}
      </g>
    </ZIndexLayer>
  )
}

/**
 * Renders threshold NoResponse arrows in a dedicated SVG layer above all symbol dots so
 * adjacent or overlapping ears (e.g., 5 dB spacing) never paint over another ear's NR arrow.
 */
export function AudiogramNoResponseArrowsLayer({
  series,
  overlappingEarPoints,
}: {
  series: AudiogramChartSeries[]
  overlappingEarPoints: ReadonlySet<string>
}) {
  const xScale = useXAxisScale(AUDIOGRAM_FREQ_AXIS_ID)
  const yScale = useYAxisScale(AUDIOGRAM_DB_AXIS_ID)
  if (xScale == null || yScale == null) return null

  const items: {
    key: string
    cx: number
    cy: number
    color: string
    earSide: 'left' | 'right'
    muted: boolean
  }[] = []
  for (const s of series) {
    const color = typeof s.color === 'string' ? s.color : '#000000'
    for (const p of s.points) {
      if (!p.noResponse || p.symbolKind === 'status_marker' || p.levelDb == null) continue
      const x = xScale(p.frequencyHz)
      const y = yScale(p.levelDb)
      if (
        typeof x !== 'number' ||
        typeof y !== 'number' ||
        !Number.isFinite(x) ||
        !Number.isFinite(y)
      ) {
        continue
      }
      const earOffset = thresholdPointOverlapOffsetPx(s.earSide, p, overlappingEarPoints)
      const anchorX = audiogramSymbolAnchorX(x + earOffset, p.symbolKind, true)
      items.push({
        key: `${s.key}-${p.frequencyHz}-${p.levelDb}`,
        cx: anchorX,
        cy: y,
        color,
        earSide: audiogramNoResponseArrowEar(p.symbolKind, s.earSide),
        muted: Boolean(s.muted),
      })
    }
  }
  if (items.length === 0) return null

  return (
    <ZIndexLayer zIndex={DefaultZIndexes.scatter}>
      <g aria-hidden className="audiogram-no-response-arrows">
        {items.map((item) => (
          <g key={item.key} opacity={item.muted ? 0.55 : undefined}>
            <AudiogramNoResponseArrow
              cx={item.cx}
              cy={item.cy}
              color={item.color}
              earSide={item.earSide}
            />
          </g>
        ))}
      </g>
    </ZIndexLayer>
  )
}

export function AudiogramStatusMarkerLayer({
  layout,
  domain,
}: {
  layout: AudiogramStatusMarkerLayout
  domain: [number, number]
}) {
  const xScale = useXAxisScale(AUDIOGRAM_FREQ_AXIS_ID)
  const yScale = useYAxisScale(AUDIOGRAM_DB_AXIS_ID)
  if (xScale == null || yScale == null || layout.stripMarkers.length === 0) return null
  const bottomDbY = yScale(AUDIOGRAM_DB_HL_DOMAIN[1])
  if (typeof bottomDbY !== 'number' || !Number.isFinite(bottomDbY)) return null
  const dividerY = bottomDbY + 16
  const stripStartY = bottomDbY + 24

  return (
    <ZIndexLayer zIndex={DefaultZIndexes.bar}>
      <g aria-hidden className="audiogram-status-markers">
        <line
          x1={0}
          x2="100%"
          y1={dividerY}
          y2={dividerY}
          stroke="#888888"
          strokeOpacity={0.35}
          strokeDasharray="3 3"
        />
        {layout.stripMarkers.map((marker) => {
          if (marker.frequencyHz < domain[0] || marker.frequencyHz > domain[1]) return null
          const x = xScale(marker.frequencyHz)
          if (typeof x !== 'number' || !Number.isFinite(x)) return null
          return (
            <AudiogramSymbol
              key={marker.key}
              cx={x}
              cy={stripStartY + marker.rowIndex * AUDIOGRAM_STATUS_STRIP_ROW_HEIGHT_PX}
              color={marker.color}
              kind="status_marker"
              label={marker.statusLabel}
            />
          )
        })}
      </g>
    </ZIndexLayer>
  )
}

function StatusSummaryGroupItems({ group }: { group: AudiogramStatusSummaryGroup }) {
  return (
    <>
      <span className="text-foreground font-medium">
        {formatFrequencyHz(group.frequencyHz)} Hz:
      </span>
      {group.entries.map((entry, idx) => (
        <span key={entry.key} style={{ color: entry.color }} className="font-medium">
          {entry.earLabel} {entry.curves.join('/')} ({entry.statusLabel})
          {idx < group.entries.length - 1 ? ',' : ''}
        </span>
      ))}
    </>
  )
}

export function AudiogramStatusSummary({
  groups,
  variant = 'inline',
}: {
  groups: AudiogramStatusSummaryGroup[]
  variant?: 'inline' | 'panel'
}) {
  if (groups.length === 0) return null
  if (variant === 'panel') {
    return (
      <div
        data-audiogram-status-summary
        className="border-border/60 bg-muted/20 text-muted-foreground rounded-lg border p-3 text-xs leading-snug"
      >
        <p className="text-foreground mb-1.5 font-medium">Not Measurable Frequencies</p>
        <ul className="space-y-1">
          {groups.map((group) => (
            <li key={group.frequencyHz} className="flex flex-wrap items-baseline gap-x-1.5">
              <StatusSummaryGroupItems group={group} />
            </li>
          ))}
        </ul>
      </div>
    )
  }
  return (
    <div
      data-audiogram-status-summary
      className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] leading-tight"
    >
      <span className="text-foreground font-medium">Not Measurable Frequencies:</span>
      {groups.map((group) => (
        <span key={group.frequencyHz} className="inline-flex flex-wrap items-center gap-x-1.5">
          <StatusSummaryGroupItems group={group} />
        </span>
      ))}
    </div>
  )
}
