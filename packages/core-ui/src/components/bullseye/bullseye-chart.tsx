import type { BullseyeBandId } from '@quiver/types'

export type BullseyeHighlight = {
  bandId: BullseyeBandId
  sign: 'over' | 'under'
  ring: number
} | null

export type BullseyeChartProps = {
  rings: number
  breakpoints: number[]
  highlight: BullseyeHighlight
  className?: string
}

const BAND_SECTORS: Record<
  BullseyeBandId,
  { top: [number, number]; bottom: [number, number]; label: string }
> = {
  low: { top: [180, 240], bottom: [120, 180], label: 'Low' },
  mid: { top: [240, 300], bottom: [60, 120], label: 'Mid' },
  high: { top: [300, 360], bottom: [0, 60], label: 'High' },
}

const BAND_ORDER: BullseyeBandId[] = ['low', 'mid', 'high']

/**
 * Ring fill in the light Nightfall family: mist at center, gently mixed toward
 * steel as severity grows. Mixing steel *into mist* (not into transparent) keeps
 * the blue mist character and avoids muddy charcoal outer rings.
 */
function ringFillColor(ringIndex: number, numRings: number): string {
  // Center stays near-white so it separates from ring-1 mist/steel fills.
  if (ringIndex === 0) return 'var(--card)'
  // Start a bit stronger than before so ring 1 isn't mist-on-mist against the center.
  const steelPct = Math.round(18 + (ringIndex / Math.max(numRings, 1)) * 28)
  return `color-mix(in oklch, var(--night-steel) ${Math.min(steelPct, 46)}%, var(--night-mist))`
}

/**
 * Selected-slice fill on the Forest ramp: darker near the center, lighter outward.
 * Uses brand forest + forest-tint so the slice stays on-system in light and dark.
 */
function highlightFillColor(ringIndex: number, numRings: number): string {
  if (ringIndex === 0) return 'var(--forest)'
  const t = (ringIndex - 1) / Math.max(numRings - 1, 1) // 0 = innermost ring, 1 = outer
  const tintPct = Math.round(18 + t * 62) // ~18% tint (dark) → ~80% tint (light)
  return `color-mix(in oklch, var(--forest-tint) ${tintPct}%, var(--forest))`
}

function describeWedge(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const gapAngle = 0.5
  const rad1 = ((startAngle + gapAngle) * Math.PI) / 180
  const rad2 = ((endAngle - gapAngle) * Math.PI) / 180
  const p1x = cx + outerR * Math.cos(rad1)
  const p1y = cy + outerR * Math.sin(rad1)
  const p2x = cx + outerR * Math.cos(rad2)
  const p2y = cy + outerR * Math.sin(rad2)
  const p3x = cx + innerR * Math.cos(rad2)
  const p3y = cy + innerR * Math.sin(rad2)
  const p4x = cx + innerR * Math.cos(rad1)
  const p4y = cy + innerR * Math.sin(rad1)

  if (innerR === 0) {
    return `M ${cx} ${cy} L ${p1x} ${p1y} A ${outerR} ${outerR} 0 0 1 ${p2x} ${p2y} Z`
  }
  return `M ${p1x} ${p1y} A ${outerR} ${outerR} 0 0 1 ${p2x} ${p2y} L ${p3x} ${p3y} A ${innerR} ${innerR} 0 0 0 ${p4x} ${p4y} Z`
}

/** Exact score cell (band + over/under + ring) — only this wedge is green. */
function isHighlightCell(
  highlight: BullseyeHighlight,
  bandId: BullseyeBandId,
  sign: 'over' | 'under',
  ring: number,
): boolean {
  if (highlight == null) return false
  return highlight.bandId === bandId && highlight.sign === sign && highlight.ring === ring
}

function bandSector(bandId: string) {
  if (!Object.hasOwn(BAND_SECTORS, bandId)) return null
  return BAND_SECTORS[bandId as BullseyeBandId]
}

/** Over is the upper sector and under is the lower. One list for every ring. */
function sectorHalves(bandId: string) {
  const sector = bandSector(bandId)
  if (sector == null) return []
  return [
    { angles: sector.top, sign: 'over' as const },
    { angles: sector.bottom, sign: 'under' as const },
  ]
}

export function BullseyeChart({ rings, breakpoints, highlight, className }: BullseyeChartProps) {
  const width = 400
  const height = 400
  const cx = width / 2
  const cy = height / 2
  const maxR = width / 2 - 40
  const radiusStep = maxR / (rings + 1)

  const activeHighlight = highlight

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      role="img"
      aria-label="Bullseye REM fitting chart"
    >
      <defs>
        <filter id="bullseye-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow
            dx="0"
            dy="1"
            stdDeviation="2"
            floodColor="var(--night)"
            floodOpacity="0.08"
          />
        </filter>
      </defs>

      {Array.from({ length: rings + 1 }, (_, ringIdx) => rings - ringIdx).map((ring) => {
        const innerR = ring === 0 ? 0 : ring * radiusStep + 2
        const outerR = (ring + 1) * radiusStep
        const fill = ringFillColor(ring, rings)

        if (ring === 0) {
          const centerHighlight = activeHighlight?.ring === 0 ? activeHighlight : null
          const lit = centerHighlight
            ? sectorHalves(centerHighlight.bandId).find((half) =>
                isHighlightCell(centerHighlight, centerHighlight.bandId, half.sign, ring),
              )
            : undefined
          return (
            <g key="center" filter="url(#bullseye-shadow)">
              <circle
                cx={cx}
                cy={cy}
                r={outerR}
                fill={fill}
                stroke="var(--night-steel)"
                strokeWidth={2}
              />
              {lit != null ? (
                <path
                  d={describeWedge(cx, cy, 0, outerR, lit.angles[0], lit.angles[1])}
                  fill={highlightFillColor(ring, rings)}
                  stroke="var(--forest-deep)"
                  strokeWidth={2.5}
                />
              ) : null}
            </g>
          )
        }

        return (
          <g key={`ring-${ring}`} filter="url(#bullseye-shadow)">
            {BAND_ORDER.flatMap((bandId) =>
              sectorHalves(bandId).map(({ angles, sign }) => {
                const isCell = isHighlightCell(activeHighlight, bandId, sign, ring)
                return (
                  <path
                    key={`${bandId}-${sign}-${ring}`}
                    d={describeWedge(cx, cy, innerR, outerR, angles[0], angles[1])}
                    fill={isCell ? highlightFillColor(ring, rings) : fill}
                    stroke={isCell ? 'var(--forest-deep)' : 'var(--night-mist-border)'}
                    strokeWidth={isCell ? 2.5 : 1}
                  />
                )
              }),
            )}
          </g>
        )
      })}

      {breakpoints.slice(0, rings).map((val, i) => {
        const radius = (i + 1) * radiusStep
        return (
          <g key={`bp-${i}`}>
            <rect
              x={cx - 15}
              y={cy - radius - 8}
              width={30}
              height={16}
              fill="var(--background)"
              rx={8}
              stroke="var(--border)"
            />
            <text
              x={cx}
              y={cy - radius + 3}
              fontSize={11}
              fontWeight={600}
              fill="var(--foreground)"
              textAnchor="middle"
            >
              {val}
            </text>
          </g>
        )
      })}

      <text
        x={cx}
        y={cy - maxR - 18}
        fontSize={12}
        fontWeight={600}
        fill="var(--muted-foreground)"
        textAnchor="middle"
      >
        Over amplified
      </text>
      <text
        x={cx}
        y={cy + maxR + 28}
        fontSize={12}
        fontWeight={600}
        fill="var(--muted-foreground)"
        textAnchor="middle"
      >
        Under amplified
      </text>

      <text
        x={cx - maxR - 8}
        y={cy - 24}
        fontSize={11}
        fontWeight={600}
        fill="var(--muted-foreground)"
        textAnchor="end"
      >
        Low
      </text>
      <text
        x={cx + maxR + 8}
        y={cy - 24}
        fontSize={11}
        fontWeight={600}
        fill="var(--muted-foreground)"
        textAnchor="start"
      >
        High
      </text>
      <text
        x={cx}
        y={cy - maxR - 2}
        fontSize={11}
        fontWeight={600}
        fill="var(--muted-foreground)"
        textAnchor="middle"
      >
        Mid
      </text>
    </svg>
  )
}
