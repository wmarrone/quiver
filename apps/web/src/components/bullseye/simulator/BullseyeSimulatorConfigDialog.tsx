import type { BullseyeConfig } from '@/components/bullseye/BullseyeConfigControls'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { useEffect, useState } from 'react'

type BullseyeSimulatorConfigDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  config: BullseyeConfig
  onSave: (config: BullseyeConfig) => void
}

export function formatSimulatorConfigSummary(config: BullseyeConfig): string {
  const breakpoints = config.breakpoints.slice(0, config.rings).join(', ')
  return `${config.rings} rings · breakpoints ${breakpoints} dB`
}

export function BullseyeSimulatorConfigDialog({
  open,
  onOpenChange,
  config,
  onSave,
}: BullseyeSimulatorConfigDialogProps) {
  const [draft, setDraft] = useState(config)

  useEffect(() => {
    if (open) setDraft(config)
  }, [open, config])

  useEffect(() => {
    if (draft.rings === draft.breakpoints.length) return
    const breakpoints = [...draft.breakpoints]
    while (breakpoints.length < draft.rings) {
      breakpoints.push((breakpoints.length + 1) * 5)
    }
    setDraft({ ...draft, breakpoints: breakpoints.slice(0, draft.rings) })
  }, [draft.rings])

  function handleSave() {
    onSave(draft)
    onOpenChange(false)
  }

  function updateBreakpoints(index: number, value: number) {
    const breakpoints = [...draft.breakpoints]
    breakpoints[index] = value
    setDraft({ ...draft, breakpoints })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Simulator configuration</DialogTitle>
          <DialogDescription>
            Set ring count and hearing-level breakpoints for the Bullseye simulator.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 py-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="sim-rings">Rings</Label>
            <Input
              id="sim-rings"
              type="number"
              min={1}
              max={10}
              className="w-24"
              value={draft.rings}
              onChange={(e) => setDraft({ ...draft, rings: parseInt(e.target.value, 10) || 3 })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label>Breakpoints (dB)</Label>
            <div className="flex flex-wrap gap-2">
              {draft.breakpoints.slice(0, draft.rings).map((bp, i) => (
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
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
