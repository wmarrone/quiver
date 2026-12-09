'use client'

import type { ReactNode, Ref } from 'react'

import type { AudiogramSymbolKind } from './audg-data.js'
import {
  AUDIOGRAM_BC_HORIZONTAL_OFFSET_PX,
  audiogramNoResponseArrowEar,
  audiogramSymbolAnchorX,
} from './audiogram-chart-utils.js'

export type AudiogramSymbolProps = {
  cx: number
  cy: number
  color: string
  kind: AudiogramSymbolKind
  /** Optional ear side used to orient directional no-response arrows on shared-glyph kinds (e.g. SF). */
  earSide?: 'left' | 'right' | 'binaural' | 'unknown'
  /** Optional aided modifier (renders a compact superscript A on AC/binaural-AC symbols). */
  aided?: boolean
  /**
   * Renders the downward-angled NoResponse arrow on standalone symbols.
   * AudiogramChart passes `suppressNoResponseArrow` so arrows render on the top
   * `AudiogramNoResponseArrowsLayer` above all adjacent/overlapping symbols.
   */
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
const BC_HORIZONTAL_OFFSET = AUDIOGRAM_BC_HORIZONTAL_OFFSET_PX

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
  const barb = 4
  const y1 = cy + SIZE
  const y2 = y1 + len
  const isRight = earSide === 'right'
  const x2 = isRight ? cx - len : cx + len
  const tipPath = isRight
    ? `M ${x2 + barb} ${y2} L ${x2} ${y2} L ${x2} ${y2 - barb}`
    : `M ${x2 - barb} ${y2} L ${x2} ${y2} L ${x2} ${y2 - barb}`
  return (
    <g>
      <line
        data-no-response-arrow={earSide}
        x1={cx}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={STROKE_WIDTH}
        strokeLinecap="round"
      />
      <path
        data-no-response-tip={earSide}
        d={tipPath}
        fill="none"
        stroke={color}
        strokeWidth={STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  )
}

export const AUDIOGRAM_LETTER_MASKED_FONT_SIZE = 11
export const AUDIOGRAM_LETTER_UNMASKED_FONT_SIZE = 14
export const AUDIOGRAM_BOXED_LETTER_HALF_SIZE = SIZE

/**
 * Shared letter glyph (S, A, B, M, U) with optional masked box frame, used by threshold
 * symbols, comfort marks, and the interactive Key Panel.
 */
export function AudiogramBoxedLetter({
  cx,
  cy,
  color,
  letter,
  masked,
  maskDataAttr = 'data-masked-modifier',
}: {
  cx: number
  cy: number
  color: string
  letter: 'S' | 'A' | 'B' | 'M' | 'U'
  masked: boolean
  maskDataAttr?: 'data-masked-modifier' | 'data-comfort-masked'
}) {
  const s = AUDIOGRAM_BOXED_LETTER_HALF_SIZE
  const text = (
    <text
      x={cx}
      y={cy}
      textAnchor="middle"
      dominantBaseline="central"
      fill={color}
      fontSize={masked ? AUDIOGRAM_LETTER_MASKED_FONT_SIZE : AUDIOGRAM_LETTER_UNMASKED_FONT_SIZE}
      fontWeight={700}
    >
      {letter}
    </text>
  )
  if (!masked) return text
  const rectProps =
    maskDataAttr === 'data-comfort-masked'
      ? { 'data-comfort-masked': 'true' }
      : { 'data-masked-modifier': 'true' }
  return (
    <g>
      <rect
        {...rectProps}
        x={cx - s}
        y={cy - s}
        width={2 * s}
        height={2 * s}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
      />
      {text}
    </g>
  )
}

function LetterGlyph({
  cx,
  cy,
  color,
  letter,
  masked,
}: {
  cx: number
  cy: number
  color: string
  letter: 'S' | 'A' | 'B'
  masked: boolean
}) {
  return <AudiogramBoxedLetter cx={cx} cy={cy} color={color} letter={letter} masked={masked} />
}

export function AudiogramSymbol({
  cx,
  cy,
  color,
  kind,
  earSide,
  aided = false,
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
  const symbolX = audiogramSymbolAnchorX(cx, kind, offsetBc)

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
    case 'binaural_sf':
      marker = <LetterGlyph cx={cx} cy={cy} color={color} letter="S" masked={false} />
      break
    case 'sf_masked':
    case 'binaural_sf_masked':
      marker = <LetterGlyph cx={cx} cy={cy} color={color} letter="S" masked />
      break
    case 'sf_aided':
    case 'binaural_sf_aided':
      marker = <LetterGlyph cx={cx} cy={cy} color={color} letter="A" masked={false} />
      break
    case 'sf_aided_masked':
    case 'binaural_sf_aided_masked':
      marker = <LetterGlyph cx={cx} cy={cy} color={color} letter="A" masked />
      break
    case 'binaural_bc':
      marker = <LetterGlyph cx={cx} cy={cy} color={color} letter="B" masked={false} />
      break
    case 'binaural_bc_masked':
      marker = <LetterGlyph cx={cx} cy={cy} color={color} letter="B" masked />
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
    case 'binaural_masked':
      marker = (
        <g>
          <polygon
            points={`${cx},${cy - s} ${cx + s},${cy} ${cx},${cy + s} ${cx - s},${cy}`}
            fill="none"
            stroke={color}
            strokeWidth={sw}
          />
          <circle data-masked-modifier="true" cx={cx} cy={cy} r={2.5} fill={color} />
        </g>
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
          fontSize={10}
          fontWeight={700}
        >
          {label ?? 'Unrecognized'}
        </text>
      )
      break
    default:
      marker = <circle cx={cx} cy={cy} r={s} fill="none" stroke={color} strokeWidth={sw} />
  }

  const showAidedBadge =
    aided && (kind.startsWith('ac_') || kind === 'binaural' || kind === 'binaural_masked')

  const arrowEar = audiogramNoResponseArrowEar(kind, earSide)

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
      {showAidedBadge ? (
        <text
          data-aided-modifier="true"
          x={symbolX + s + 1}
          y={cy - s + 1}
          textAnchor="start"
          dominantBaseline="central"
          fill={color}
          fontSize={8}
          fontWeight={700}
        >
          A
        </text>
      ) : null}
      {noResponse && kind !== 'status_marker' ? (
        <AudiogramNoResponseArrow cx={symbolX} cy={cy} color={color} earSide={arrowEar} />
      ) : null}
    </g>
  )
}
