'use client'

import { useXAxisScale, useYAxisScale } from 'recharts'

import {
  AUDIOGRAM_DB_AXIS_ID,
  AUDIOGRAM_EAR_OVERLAP_OFFSET_PX,
  AUDIOGRAM_FREQ_AXIS_ID,
} from './audiogram-chart-utils.js'
import type { AudiogramComfortSeries } from './audiogram-comfort-series.js'
import { AudiogramNoResponseArrow } from './audiogram-symbols.js'

function finiteScale(
  scale: ((value: number) => number | undefined) | undefined,
  value: number,
): number | null {
  if (scale == null) return null
  const plotted = scale(value)
  return typeof plotted === 'number' && Number.isFinite(plotted) ? plotted : null
}

type ComfortCoord = {
  x: number
  y: number
  noResponse: boolean
  overlapKey: string
}

function overlapPointKey(
  glyph: AudiogramComfortSeries['glyph'],
  frequencyHz: number,
  levelDb: number,
): string {
  return `${glyph}:${frequencyHz}:${levelDb}`
}

function overlappingEarPointKeys(series: AudiogramComfortSeries[]): Set<string> {
  const leftKeys = new Set<string>()
  const rightKeys = new Set<string>()
  for (const item of series) {
    if (item.earSide !== 'left' && item.earSide !== 'right') continue
    const target = item.earSide === 'left' ? leftKeys : rightKeys
    for (const point of item.points) {
      if (point.levelDb == null) continue
      target.add(overlapPointKey(item.glyph, point.frequencyHz, point.levelDb))
    }
  }
  const overlapping = new Set<string>()
  for (const key of leftKeys) {
    if (rightKeys.has(key)) overlapping.add(key)
  }
  return overlapping
}

function buildComfortSegments(
  glyph: AudiogramComfortSeries['glyph'],
  points: AudiogramComfortSeries['points'],
  xScale: ((value: number) => number | undefined) | undefined,
  yScale: ((value: number) => number | undefined) | undefined,
): ComfortCoord[][] {
  const segments: ComfortCoord[][] = []
  let current: ComfortCoord[] = []
  for (const point of points) {
    if (point.levelDb == null) {
      if (current.length > 0) {
        segments.push(current)
        current = []
      }
      continue
    }
    const x = finiteScale(xScale, point.frequencyHz)
    const y = finiteScale(yScale, point.levelDb)
    if (x == null || y == null) continue
    current.push({
      x,
      y,
      noResponse: point.noResponse,
      overlapKey: overlapPointKey(glyph, point.frequencyHz, point.levelDb),
    })
  }
  if (current.length > 0) segments.push(current)
  return segments
}

function ComfortSeriesMark({
  series,
  overlapping,
}: {
  series: AudiogramComfortSeries
  overlapping: ReadonlySet<string>
}) {
  const xScale = useXAxisScale(AUDIOGRAM_FREQ_AXIS_ID)
  const yScale = useYAxisScale(AUDIOGRAM_DB_AXIS_ID)
  const segments = buildComfortSegments(series.glyph, series.points, xScale, yScale)
  if (segments.length === 0) return null
  const arrowEar = series.earSide === 'left' ? 'left' : 'right'
  const earOffset =
    series.earSide === 'right'
      ? -AUDIOGRAM_EAR_OVERLAP_OFFSET_PX
      : series.earSide === 'left'
        ? AUDIOGRAM_EAR_OVERLAP_OFFSET_PX
        : 0
  const coords = segments.flat()
  return (
    <g>
      {segments.map((segment, segmentIndex) => (
        <polyline
          key={`${series.key}-seg-${segmentIndex}`}
          data-comfort-glyph={series.glyph}
          points={segment.map((coord) => `${coord.x},${coord.y}`).join(' ')}
          fill="none"
          stroke={series.color}
          strokeWidth={1.5}
          strokeDasharray="4 3"
        />
      ))}
      {coords.map((coord, index) => {
        const markX = overlapping.has(coord.overlapKey) ? coord.x + earOffset : coord.x
        return (
          <g key={`${series.key}-${index}`}>
            <text
              x={markX}
              y={coord.y}
              textAnchor="middle"
              dominantBaseline="central"
              fill={series.color}
              fontSize={14}
              fontWeight={700}
            >
              {series.glyph}
            </text>
            {coord.noResponse ? (
              <AudiogramNoResponseArrow
                cx={markX}
                cy={coord.y}
                color={series.color}
                earSide={arrowEar}
              />
            ) : null}
          </g>
        )
      })}
    </g>
  )
}

export function AudiogramComfortLayer({ series }: { series: AudiogramComfortSeries[] }) {
  if (series.length === 0) return null
  const overlapping = overlappingEarPointKeys(series)
  return (
    <g aria-hidden className="audiogram-comfort-layer">
      {series.map((item) => (
        <ComfortSeriesMark key={item.key} series={item} overlapping={overlapping} />
      ))}
    </g>
  )
}
