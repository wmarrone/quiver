import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  BULLSEYE_BREAKPOINT_MAX,
  BULLSEYE_RING_MAX,
  BULLSEYE_RING_MIN,
  bullseyeDefaultChartSchema,
  resizeBreakpoints,
  type BullseyeDefaultChart,
} from '@quiver/types'
import { useEffect, useState } from 'react'

const RANGE_MESSAGE = 'breakpoint out of range'

type RingsBreakpointsFieldsProps = {
  rings: number
  breakpoints: readonly number[]
  seed: BullseyeDefaultChart
  mode: 'settings' | 'session'
  idPrefix?: string
  disabled?: boolean
  onChange: (next: { rings: number; breakpoints: number[] }) => void
  /** Settings page disables Save while the draft fails this control's checks. */
  onValidityChange?: (valid: boolean) => void
}

function inRange(value: number, mode: 'settings' | 'session'): boolean {
  if (!Number.isFinite(value)) return false
  if (mode === 'settings') return value > 0 && value <= BULLSEYE_BREAKPOINT_MAX
  return value >= -BULLSEYE_BREAKPOINT_MAX && value <= BULLSEYE_BREAKPOINT_MAX
}

function schemaMessage(rings: number, breakpoints: readonly number[]): string | null {
  const parsed = bullseyeDefaultChartSchema.safeParse({ rings, breakpoints: [...breakpoints] })
  if (parsed.success) return null
  return parsed.error.issues[0]?.message ?? 'Invalid chart'
}

export function RingsBreakpointsFields({
  rings,
  breakpoints,
  seed,
  mode,
  idPrefix = 'bullseye',
  disabled = false,
  onChange,
  onValidityChange,
}: RingsBreakpointsFieldsProps) {
  const [rangeError, setRangeError] = useState<string | null>(null)
  const schemaError = mode === 'settings' ? schemaMessage(rings, breakpoints) : null
  const visibleError = rangeError ?? schemaError

  useEffect(() => {
    onValidityChange?.(visibleError == null)
  }, [onValidityChange, visibleError])

  function changeRings(raw: string) {
    if (raw.trim() === '') return
    const parsed = Number.parseInt(raw, 10)
    if (!Number.isFinite(parsed)) return
    const nextRings = Math.min(BULLSEYE_RING_MAX, Math.max(BULLSEYE_RING_MIN, parsed))
    setRangeError(null)
    onChange({
      rings: nextRings,
      breakpoints: resizeBreakpoints(breakpoints, nextRings, seed),
    })
  }

  function changeBreakpoint(index: number, raw: string) {
    if (raw.trim() === '' || raw === '-' || raw === '.' || raw === '-.') return
    const parsed = Number.parseFloat(raw)
    if (!Number.isFinite(parsed)) return
    if (!inRange(parsed, mode)) {
      setRangeError(RANGE_MESSAGE)
      return
    }
    setRangeError(null)
    const next = [...breakpoints]
    next[index] = parsed
    onChange({ rings, breakpoints: next })
  }

  const ringsId = `${idPrefix}-rings`

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor={ringsId}>Rings</Label>
          <Input
            id={ringsId}
            type="number"
            min={BULLSEYE_RING_MIN}
            max={BULLSEYE_RING_MAX}
            className="w-24"
            value={rings}
            disabled={disabled}
            onChange={(e) => changeRings(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label>Breakpoints (dB)</Label>
          <div className="flex flex-wrap gap-2">
            {breakpoints.slice(0, rings).map((bp, i) => (
              <Input
                key={i}
                type="number"
                className="w-20"
                aria-label={`Breakpoint ${i + 1}`}
                value={bp}
                disabled={disabled}
                onChange={(e) => changeBreakpoint(i, e.target.value)}
              />
            ))}
          </div>
        </div>
      </div>
      {visibleError != null ? (
        <p className="text-destructive text-sm" role="alert">
          {visibleError}
        </p>
      ) : null}
    </div>
  )
}
