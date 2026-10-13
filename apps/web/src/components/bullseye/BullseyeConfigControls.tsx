import { RingsBreakpointsFields } from '@/components/bullseye/RingsBreakpointsFields'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import type { BullseyeDefaultChart } from '@quiver/types'

import { parseUiWeight } from '@/components/bullseye/bullseyeWeightUtils'

export type BullseyeConfig = {
  rings: number
  breakpoints: number[]
  /** Frequency weights in UI scale (×100; e.g. 3.28 = 0.0328 API). */
  weights: Record<string, number>
}

type BullseyeConfigControlsProps = {
  config: BullseyeConfig
  seed: BullseyeDefaultChart
  frequencies: number[]
  onChange: (config: BullseyeConfig) => void
  title?: string
}

export function BullseyeConfigControls({
  config,
  seed,
  frequencies,
  onChange,
  title = 'Configuration',
}: BullseyeConfigControlsProps) {
  function updateWeight(freq: number, value: number) {
    onChange({
      ...config,
      weights: { ...config.weights, [String(freq)]: value },
    })
  }

  return (
    <div className="border-border bg-muted/30 flex flex-col gap-4 rounded-lg border p-4">
      <p className="text-sm font-medium">{title}</p>
      <RingsBreakpointsFields
        mode="session"
        rings={config.rings}
        breakpoints={config.breakpoints}
        seed={seed}
        onChange={(next) => onChange({ ...config, ...next })}
      />
      <div>
        <Label className="mb-2 block">Frequency weights</Label>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-9">
          {frequencies.map((freq) => (
            <div key={freq} className="flex flex-col gap-1">
              <Label className="text-muted-foreground text-xs">{freq} Hz</Label>
              <Input
                type="number"
                step={0.01}
                value={config.weights[String(freq)] ?? 1}
                onChange={(e) => updateWeight(freq, parseUiWeight(e.target.value))}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
