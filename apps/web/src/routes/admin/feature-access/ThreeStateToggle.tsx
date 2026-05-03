import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import type { AccessTriState } from './buildDefaultsState'

type ThreeStateToggleProps = {
  value: AccessTriState
  onChange: (next: AccessTriState) => void
  disabled?: boolean
  /** Short labels for dense grids */
  compact?: boolean
}

export function ThreeStateToggle({
  value,
  onChange,
  disabled = false,
  compact = true,
}: ThreeStateToggleProps) {
  const inh = compact ? '—' : 'Inherit'
  const off = compact ? 'Off' : 'Disabled'
  const on = compact ? 'On' : 'Enabled'
  return (
    <ToggleGroup
      type="single"
      size="sm"
      variant="outline"
      spacing={0}
      className="justify-center"
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        if (v === 'enabled' || v === 'disabled' || v === 'inherit') {
          onChange(v)
        }
      }}
    >
      <ToggleGroupItem value="inherit" aria-label="Inherit default">
        {inh}
      </ToggleGroupItem>
      <ToggleGroupItem value="disabled" aria-label="Disabled">
        {off}
      </ToggleGroupItem>
      <ToggleGroupItem value="enabled" aria-label="Enabled">
        {on}
      </ToggleGroupItem>
    </ToggleGroup>
  )
}
