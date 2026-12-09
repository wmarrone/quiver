'use client'

import { isAidedHearingInstrumentCondition } from '@quiver/types'
import { DefaultZIndexes, useXAxisScale, useYAxisScale, ZIndexLayer } from 'recharts'

import {
  AUDIOGRAM_DB_AXIS_ID,
  AUDIOGRAM_EAR_OVERLAP_OFFSET_PX,
  AUDIOGRAM_FREQ_AXIS_ID,
  AUDIOGRAM_WIDE_EAR_OVERLAP_OFFSET_PX,
} from './audiogram-chart-utils.js'
import {
  comfortTransducerCue,
  type AudiogramComfortSeries,
  type ComfortGlyph,
  type ComfortTransducerCue,
} from './audiogram-comfort-series.js'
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
  masked: boolean
  overlapKey: string
}

function glyphsWithMultipleTransducers(series: AudiogramComfortSeries[]): Set<ComfortGlyph> {
  const cuesByGlyph = new Map<ComfortGlyph, Set<ComfortTransducerCue>>()
  for (const item of series) {
    const cue = comfortTransducerCue(item)
    if (cue == null) continue
    const set = cuesByGlyph.get(item.glyph) ?? new Set<ComfortTransducerCue>()
    set.add(cue)
    cuesByGlyph.set(item.glyph, set)
  }
  const multi = new Set<ComfortGlyph>()
  for (const [glyph, set] of cuesByGlyph) {
    if (set.size > 1) multi.add(glyph)
  }
  return multi
}

function glyphsWithMixedAided(series: AudiogramComfortSeries[]): Set<ComfortGlyph> {
  const statesByGlyph = new Map<ComfortGlyph, Set<boolean>>()
  for (const item of series) {
    const set = statesByGlyph.get(item.glyph) ?? new Set<boolean>()
    set.add(isAidedHearingInstrumentCondition(item.hearingInstrumentCondition))
    statesByGlyph.set(item.glyph, set)
  }
  const mixed = new Set<ComfortGlyph>()
  for (const [glyph, set] of statesByGlyph) {
    if (set.size > 1) mixed.add(glyph)
  }
  return mixed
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
      masked: point.masked === true,
      overlapKey: overlapPointKey(glyph, point.frequencyHz, point.levelDb),
    })
  }
  if (current.length > 0) segments.push(current)
  return segments
}

function ComfortSeriesMark({
  series,
  overlapping,
  transducerCue,
  showAidedCue,
}: {
  series: AudiogramComfortSeries
  overlapping: ReadonlySet<string>
  transducerCue: ComfortTransducerCue | null
  showAidedCue: boolean
}) {
  const xScale = useXAxisScale(AUDIOGRAM_FREQ_AXIS_ID)
  const yScale = useYAxisScale(AUDIOGRAM_DB_AXIS_ID)
  const segments = buildComfortSegments(series.glyph, series.points, xScale, yScale)
  if (segments.length === 0) return null
  const arrowEar = series.earSide === 'left' ? 'left' : 'right'
  const earDir = series.earSide === 'right' ? -1 : series.earSide === 'left' ? 1 : 0
  const coords = segments.flat()
  const hasOverlap =
    series.earSide === 'left' && coords.some((coord) => overlapping.has(coord.overlapKey))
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
          strokeDashoffset={hasOverlap ? 3.5 : undefined}
        />
      ))}
      {coords.map((coord, index) => {
        const earOffset =
          earDir *
          (coord.masked ? AUDIOGRAM_WIDE_EAR_OVERLAP_OFFSET_PX : AUDIOGRAM_EAR_OVERLAP_OFFSET_PX)
        const markX = overlapping.has(coord.overlapKey) ? coord.x + earOffset : coord.x
        return (
          <g key={`${series.key}-${index}`}>
            {coord.masked ? (
              <rect
                data-comfort-masked="true"
                x={markX - 7}
                y={coord.y - 7}
                width={14}
                height={14}
                fill="none"
                stroke={series.color}
                strokeWidth={1.5}
              />
            ) : null}
            <text
              x={markX}
              y={coord.y}
              textAnchor="middle"
              dominantBaseline="central"
              fill={series.color}
              fontSize={coord.masked ? 11 : 14}
              fontWeight={700}
            >
              {series.glyph}
            </text>
            {transducerCue != null ? (
              <text
                data-comfort-transducer={transducerCue}
                x={markX + (coord.masked ? 9 : 7)}
                y={coord.y + 6}
                textAnchor="start"
                dominantBaseline="central"
                fill={series.color}
                fontSize={10}
                fontWeight={700}
              >
                {transducerCue}
              </text>
            ) : null}
            {showAidedCue ? (
              <text
                data-comfort-aided="true"
                x={markX + (coord.masked ? 9 : 7)}
                y={coord.y - 6}
                textAnchor="start"
                dominantBaseline="central"
                fill={series.color}
                fontSize={9}
                fontWeight={700}
              >
                A
              </text>
            ) : null}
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
  const multiTransducer = glyphsWithMultipleTransducers(series)
  const mixedAided = glyphsWithMixedAided(series)
  return (
    <ZIndexLayer zIndex={DefaultZIndexes.bar}>
      <g aria-hidden className="audiogram-comfort-layer">
        {series.map((item) => (
          <ComfortSeriesMark
            key={item.key}
            series={item}
            overlapping={overlapping}
            transducerCue={multiTransducer.has(item.glyph) ? comfortTransducerCue(item) : null}
            showAidedCue={
              mixedAided.has(item.glyph) &&
              isAidedHearingInstrumentCondition(item.hearingInstrumentCondition)
            }
          />
        ))}
      </g>
    </ZIndexLayer>
  )
}
