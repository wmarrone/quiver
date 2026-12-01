'use client'

import { useXAxisScale, useYAxisScale } from 'recharts'

import { AUDIOGRAM_DB_AXIS_ID, AUDIOGRAM_FREQ_AXIS_ID } from './audiogram-chart-utils.js'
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
}

function buildComfortSegments(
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
    current.push({ x, y, noResponse: point.noResponse })
  }
  if (current.length > 0) segments.push(current)
  return segments
}

function ComfortSeriesMark({ series }: { series: AudiogramComfortSeries }) {
  const xScale = useXAxisScale(AUDIOGRAM_FREQ_AXIS_ID)
  const yScale = useYAxisScale(AUDIOGRAM_DB_AXIS_ID)
  const segments = buildComfortSegments(series.points, xScale, yScale)
  if (segments.length === 0) return null
  const arrowEar = series.earSide === 'left' ? 'left' : 'right'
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
      {coords.map((coord, index) => (
        <g key={`${series.key}-${index}`}>
          <text
            x={coord.x}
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
              cx={coord.x}
              cy={coord.y}
              color={series.color}
              earSide={arrowEar}
            />
          ) : null}
        </g>
      ))}
    </g>
  )
}

export function AudiogramComfortLayer({ series }: { series: AudiogramComfortSeries[] }) {
  if (series.length === 0) return null
  return (
    <g aria-hidden className="audiogram-comfort-layer">
      {series.map((item) => (
        <ComfortSeriesMark key={item.key} series={item} />
      ))}
    </g>
  )
}
