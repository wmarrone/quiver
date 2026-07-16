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
  help?: string
  changed?: boolean
  onReset?: () => void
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
  help,
  changed = false,
  onReset,
  className,
}: LabeledSliderProps) {
  const id = React.useId()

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
        <Label htmlFor={id} className="text-foreground truncate text-xs font-medium">
          {label}
        </Label>
      </div>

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
          changed && 'border-primary bg-primary/10 font-semibold',
        )}
      />

      <div className="text-muted-foreground flex min-w-[4.5rem] shrink-0 items-center gap-1 text-xs">
        {unit}
        {changed && onReset != null ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-6"
            onClick={onReset}
            aria-label={`Reset ${label}`}
            title="Reset"
          >
            <RotateCcwIcon className="size-3" />
          </Button>
        ) : null}
      </div>

      {badge != null ? <div className="flex shrink-0 justify-end">{badge}</div> : null}
    </div>
  )
}

export { LabeledSlider }
