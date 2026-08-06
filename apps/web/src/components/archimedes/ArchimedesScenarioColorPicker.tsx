import { ARCHIMEDES_SCENARIO_COLORS } from '@/components/archimedes/archimedesScenarioColors'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@quiver/core-ui/components/ui/popover'
import { cn } from '@quiver/core-ui/lib/utils'
import { CheckIcon } from 'lucide-react'
import { useState } from 'react'

export type ArchimedesScenarioColorPickerProps = {
  color: string
  onColorChange: (color: string) => void
  /** Accessible name for the swatch trigger (e.g. scenario name). */
  label?: string
  className?: string
}

export function ArchimedesScenarioColorPicker({
  color,
  onColorChange,
  label = 'Scenario color',
  className,
}: ArchimedesScenarioColorPickerProps) {
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'border-border hover:outline-ring/40 focus-visible:outline-ring size-3 shrink-0 rounded-full border outline-offset-2 transition-shadow hover:outline-2 focus-visible:outline-2',
            className,
          )}
          style={{ backgroundColor: color }}
          aria-label={`Change color for ${label}`}
          title="Change scenario color"
        />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-2">
        <div className="grid grid-cols-5 gap-1.5" role="listbox" aria-label="Scenario colors">
          {ARCHIMEDES_SCENARIO_COLORS.map((swatch) => {
            const selected = swatch === color
            return (
              <Button
                key={swatch}
                type="button"
                variant="ghost"
                size="icon-sm"
                role="option"
                aria-selected={selected}
                aria-label={swatch}
                className={cn(
                  'size-7 rounded-full border p-0',
                  selected ? 'border-foreground ring-foreground/30 ring-2' : 'border-border',
                )}
                style={{ backgroundColor: swatch }}
                onClick={() => {
                  onColorChange(swatch)
                  setOpen(false)
                }}
              >
                {selected ? <CheckIcon className="size-3.5 text-white drop-shadow" /> : null}
              </Button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
