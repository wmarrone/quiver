'use client'

import type { ReactNode, Ref } from 'react'

import type { AudiogramSymbolKind } from './audg-data.js'

export type AudiogramSymbolProps = {
  cx: number
  cy: number
  color: string
  kind: AudiogramSymbolKind
  /** Optional ear side used to orient directional no-response arrows on shared-glyph kinds (e.g. SF). */
  earSide?: 'left' | 'right' | 'binaural' | 'unknown'
  noResponse?: boolean
  /** Offset right/left BC symbols horizontally across the frequency line (ANSI/ASHA). Disable in legends. */
  offsetBc?: boolean
  /** CNT, DNT, NM, or Unrecognized. Used when kind is status_marker. */
  label?: string
  captureRef?: Ref<SVGCircleElement>
}

const STROKE_WIDTH = 2
const SIZE = 7
const BC_HALF_WIDTH = 3
const BC_HORIZONTAL_OFFSET = 7

export function AudiogramNoResponseArrow({
  cx,
  cy,
  color,
  earSide,
}: {
  cx: number
  cy: number
  color: string
  earSide: 'left' | 'right'
}) {
  const len = 7
  if (earSide === 'right') {
    return (
      <line
        data-no-response-arrow="right"
        x1={cx}
        y1={cy + SIZE}
        x2={cx - len}
        y2={cy + SIZE + len}
        stroke={color}
        strokeWidth={STROKE_WIDTH}
        strokeLinecap="round"
      />
    )
  }
  return (
    <line
      data-no-response-arrow="left"
      x1={cx}
      y1={cy + SIZE}
      x2={cx + len}
      y2={cy + SIZE + len}
      stroke={color}
      strokeWidth={STROKE_WIDTH}
      strokeLinecap="round"
    />
  )
}

export function AudiogramSymbol({
  cx,
  cy,
  color,
  kind,
  earSide,
  noResponse = false,
  offsetBc = true,
  label,
  captureRef,
}: AudiogramSymbolProps) {
  const sw = STROKE_WIDTH
  const s = SIZE
  const bcOffset = offsetBc ? BC_HORIZONTAL_OFFSET : 0
  const bcRightX = cx - bcOffset
  const bcLeftX = cx + bcOffset
  const symbolX = kind.startsWith('bc_right') ? bcRightX : kind.startsWith('bc_left') ? bcLeftX : cx

  let marker: ReactNode = null

  switch (kind) {
    case 'ac_right_circle':
    case 'unknown_circle':
      marker = <circle cx={cx} cy={cy} r={s} fill="none" stroke={color} strokeWidth={sw} />
      break
    case 'ac_right_triangle':
      marker = (
        <polygon
          points={`${cx},${cy - s} ${cx - s},${cy + s - 1} ${cx + s},${cy + s - 1}`}
          fill="none"
          stroke={color}
          strokeWidth={sw}
        />
      )
      break
    case 'ac_left_cross':
    case 'unknown_cross':
      marker = (
        <g stroke={color} strokeWidth={sw} strokeLinecap="round">
          <line x1={cx - s} y1={cy - s} x2={cx + s} y2={cy + s} />
          <line x1={cx - s} y1={cy + s} x2={cx + s} y2={cy - s} />
        </g>
      )
      break
    case 'ac_left_square':
    case 'unknown_square':
      marker = (
        <rect
          x={cx - s + 1}
          y={cy - s + 1}
          width={2 * s - 2}
          height={2 * s - 2}
          fill="none"
          stroke={color}
          strokeWidth={sw}
        />
      )
      break
    case 'bc_right_bracket':
      marker = (
        <path
          d={`M ${bcRightX + BC_HALF_WIDTH} ${cy - s} L ${bcRightX - BC_HALF_WIDTH} ${cy} L ${bcRightX + BC_HALF_WIDTH} ${cy + s}`}
          fill="none"
          stroke={color}
          strokeWidth={sw}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
      break
    case 'bc_right_bracket_masked':
      marker = (
        <path
          d={`M ${bcRightX + BC_HALF_WIDTH} ${cy - s} L ${bcRightX - BC_HALF_WIDTH} ${cy - s} L ${bcRightX - BC_HALF_WIDTH} ${cy + s} L ${bcRightX + BC_HALF_WIDTH} ${cy + s}`}
          fill="none"
          stroke={color}
          strokeWidth={sw}
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      )
      break
    case 'bc_left_bracket':
      marker = (
        <path
          d={`M ${bcLeftX - BC_HALF_WIDTH} ${cy - s} L ${bcLeftX + BC_HALF_WIDTH} ${cy} L ${bcLeftX - BC_HALF_WIDTH} ${cy + s}`}
          fill="none"
          stroke={color}
          strokeWidth={sw}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
      break
    case 'bc_left_bracket_masked':
      marker = (
        <path
          d={`M ${bcLeftX - BC_HALF_WIDTH} ${cy - s} L ${bcLeftX + BC_HALF_WIDTH} ${cy - s} L ${bcLeftX + BC_HALF_WIDTH} ${cy + s} L ${bcLeftX - BC_HALF_WIDTH} ${cy + s}`}
          fill="none"
          stroke={color}
          strokeWidth={sw}
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      )
      break
    case 'sf':
      marker = (
        <text
          x={cx}
          y={cy}
          textAnchor="middle"
          dominantBaseline="central"
          fill={color}
          fontSize={14}
          fontWeight={700}
        >
          S
        </text>
      )
      break
    case 'binaural':
      marker = (
        <polygon
          points={`${cx},${cy - s} ${cx + s},${cy} ${cx},${cy + s} ${cx - s},${cy}`}
          fill="none"
          stroke={color}
          strokeWidth={sw}
        />
      )
      break
    case 'status_marker':
      marker = (
        <text
          x={cx}
          y={cy}
          textAnchor="middle"
          dominantBaseline="central"
          fill={color}
          fontSize={12}
          fontWeight={700}
        >
          {label ?? 'Unrecognized'}
        </text>
      )
      break
    default:
      marker = <circle cx={cx} cy={cy} r={s} fill="none" stroke={color} strokeWidth={sw} />
  }

  const arrowEar =
    kind.startsWith('bc_left') ||
    kind.startsWith('ac_left') ||
    kind === 'unknown_cross' ||
    kind === 'unknown_square' ||
    (kind === 'sf' && earSide === 'left')
      ? 'left'
      : 'right'

  return (
    <g>
      <circle
        ref={captureRef}
        cx={symbolX}
        cy={cy}
        r={12}
        fill="transparent"
        stroke="none"
        pointerEvents="all"
      />
      {marker}
      {noResponse && kind !== 'status_marker' ? (
        <AudiogramNoResponseArrow cx={symbolX} cy={cy} color={color} earSide={arrowEar} />
      ) : null}
    </g>
  )
}
