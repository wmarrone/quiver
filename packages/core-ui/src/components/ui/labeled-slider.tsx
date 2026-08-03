'use client'

import * as React from 'react'
import { RotateCcwIcon, CircleHelpIcon } from 'lucide-react'

import { cn } from '@quiver/core-ui/lib/utils'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Slider } from '@quiver/core-ui/components/ui/slider'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'

export type LabeledSliderProps = {
  label: string
  value: number
  onValueChange: (value: number) => void
  min: number
  max: number
  step: number
  unit?: React.ReactNode
  badge?: React.ReactNode
  /** Optional action control rendered next to the label (e.g. a trend chart button). */
  action?: React.ReactNode
  help?: string
  changed?: boolean
  onReset?: () => void
  /**
   * When `changed`, tint the input border/ring and reset control with this color
   * (e.g. the active scenario swatch). Falls back to primary when omitted.
   */
  accentColor?: string
  /** When true, slider and numeric input are disabled and muted; reset is hidden. */
  readOnly?: boolean
  /**
   * When true with readOnly, show an em dash instead of the numeric value
   * (e.g. Current Actuals when the lever was not hydrated from measured data).
   */
  valueUnavailable?: boolean
  /**
   * When true, render the range slider next to the number input (horizontal layout).
   * Defaults to false (number input stacked under the label).
   */
  showSlider?: boolean
  className?: string
}

function LabeledSlider({
  label,
  value,
  onValueChange,
  min,
  max,
  step,
  unit,
  badge,
  action,
  help,
  changed = false,
  onReset,
  accentColor,
  readOnly = false,
  valueUnavailable = false,
  showSlider = false,
  className,
}: LabeledSliderProps) {
  const id = React.useId()
  const useAccent = changed && accentColor != null && accentColor.length > 0

  const labelRow = (
    <div className="flex min-w-0 items-center gap-1.5">
      {help != null && help.length > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground inline-flex size-4 shrink-0 items-center justify-center rounded-full"
              aria-label={`Help: ${label}`}
            >
              <CircleHelpIcon className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-xs text-left font-normal">
            {help}
          </TooltipContent>
        </Tooltip>
      ) : null}
      <Label
        htmlFor={readOnly ? undefined : id}
        className="text-foreground truncate text-xs font-medium"
      >
        {label}
      </Label>
      {action != null ? <div className="flex shrink-0 items-center">{action}</div> : null}
      {badge != null ? <div className="ml-auto flex shrink-0 justify-end">{badge}</div> : null}
    </div>
  )

  const valueControl = readOnly ? (
    <output
      aria-label={label}
      className="text-foreground h-8 w-[4.75rem] shrink-0 text-right text-sm font-semibold tabular-nums leading-8"
    >
      {valueUnavailable ? '—' : value.toLocaleString()}
    </output>
  ) : (
    <Input
      id={id}
      type="number"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => {
        const raw = e.target.value
        onValueChange(raw === '' ? 0 : Number.parseFloat(raw))
      }}
      className={cn(
        'h-8 w-[4.75rem] shrink-0 text-right tabular-nums',
        changed && !useAccent && 'border-primary ring-primary/40 ring-1',
      )}
      style={
        useAccent
          ? {
              borderColor: accentColor,
              boxShadow: `0 0 0 1px color-mix(in oklab, ${accentColor} 40%, transparent)`,
            }
          : undefined
      }
    />
  )

  const resetButton =
    !readOnly && changed && onReset != null ? (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={cn('size-6', !useAccent && 'text-primary hover:text-primary')}
        style={useAccent ? { color: accentColor } : undefined}
        onClick={onReset}
        aria-label={`Reset ${label}`}
        title="Reset to current"
      >
        <RotateCcwIcon className="size-3.5" />
      </Button>
    ) : null

  const unitRow = (
    <div className="text-muted-foreground flex min-w-0 items-center gap-1 text-xs">
      {unit}
      {resetButton}
    </div>
  )

  if (!showSlider) {
    return (
      <div data-slot="labeled-slider" className={cn('flex flex-col gap-1 py-1.5', className)}>
        {labelRow}
        <div className="flex items-center gap-2">
          {valueControl}
          {unitRow}
        </div>
      </div>
    )
  }

  return (
    <div
      data-slot="labeled-slider"
      className={cn('flex flex-wrap items-center gap-2 py-1.5 sm:flex-nowrap', className)}
    >
      <div className="flex min-w-0 basis-full items-center gap-1.5 sm:shrink-0 sm:basis-[11.5rem]">
        {help != null && help.length > 0 ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground inline-flex size-4 shrink-0 items-center justify-center rounded-full"
                aria-label={`Help: ${label}`}
              >
                <CircleHelpIcon className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-xs text-left font-normal">
              {help}
            </TooltipContent>
          </Tooltip>
        ) : null}
        <Label
          htmlFor={readOnly ? undefined : id}
          className="text-foreground truncate text-xs font-medium"
        >
          {label}
        </Label>
        {action != null ? <div className="flex shrink-0 items-center">{action}</div> : null}
      </div>

      {readOnly ? (
        <>
          <div className="min-w-12 flex-1" aria-hidden />
          {valueControl}
        </>
      ) : (
        <>
          <Slider
            className="min-w-12 flex-1"
            min={min}
            max={max}
            step={step}
            value={[value]}
            onValueChange={(vals) => {
              const next = vals[0]
              if (next != null) onValueChange(next)
            }}
          />
          {valueControl}
        </>
      )}

      <div className="text-muted-foreground flex min-w-[4.5rem] shrink-0 items-center gap-1 text-xs">
        {unit}
        {resetButton}
      </div>

      {badge != null ? <div className="flex shrink-0 justify-end">{badge}</div> : null}
    </div>
  )
}

export { LabeledSlider }
