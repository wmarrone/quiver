import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'

import {
  BULLSEYE_DEFAULT_UI_WEIGHTS,
  parseUiWeight,
} from '@/components/bullseye/bullseyeWeightUtils'

export type BullseyeConfig = {
  rings: number
  breakpoints: number[]
  /** Frequency weights in UI scale (×100; e.g. 3.28 = 0.0328 API). */
  weights: Record<string, number>
}

type BullseyeConfigControlsProps = {
  config: BullseyeConfig
  frequencies: number[]
  onChange: (config: BullseyeConfig) => void
  title?: string
}

export function BullseyeConfigControls({
  config,
  frequencies,
  onChange,
  title = 'Configuration',
}: BullseyeConfigControlsProps) {
  function updateBreakpoints(index: number, value: number) {
    const breakpoints = [...config.breakpoints]
    breakpoints[index] = value
    onChange({ ...config, breakpoints })
  }

  function updateWeight(freq: number, value: number) {
    onChange({
      ...config,
      weights: { ...config.weights, [String(freq)]: value },
    })
  }

  return (
    <div className="border-border bg-muted/30 flex flex-col gap-4 rounded-lg border p-4">
      <p className="text-sm font-medium">{title}</p>
      <div className="flex flex-wrap gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="bullseye-rings">Rings</Label>
          <Input
            id="bullseye-rings"
            type="number"
            min={1}
            max={10}
            className="w-24"
            value={config.rings}
            onChange={(e) => onChange({ ...config, rings: parseInt(e.target.value, 10) || 3 })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label>Breakpoints (dB)</Label>
          <div className="flex flex-wrap gap-2">
            {config.breakpoints.slice(0, config.rings).map((bp, i) => (
              <Input
                key={i}
                type="number"
                className="w-20"
                value={bp}
                onChange={(e) => updateBreakpoints(i, parseFloat(e.target.value) || 0)}
              />
            ))}
          </div>
        </div>
      </div>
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

export const DEFAULT_BULLSEYE_CONFIG: BullseyeConfig = {
  rings: 3,
  breakpoints: [5, 10, 15],
  weights: { ...BULLSEYE_DEFAULT_UI_WEIGHTS },
}

/** @deprecated Use BullseyeConfig */
export type BullseyeOperatorConfig = BullseyeConfig

/** @deprecated Use DEFAULT_BULLSEYE_CONFIG */
export const DEFAULT_OPERATOR_CONFIG = DEFAULT_BULLSEYE_CONFIG

/** @deprecated Use BullseyeConfigControls */
export const BullseyeOperatorControls = BullseyeConfigControls
