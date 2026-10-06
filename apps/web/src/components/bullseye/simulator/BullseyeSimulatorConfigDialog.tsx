import type { BullseyeConfig } from '@/components/bullseye/BullseyeConfigControls'
import { RingsBreakpointsFields } from '@/components/bullseye/RingsBreakpointsFields'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import type { BullseyeDefaultChart } from '@quiver/types'
import { useEffect, useState } from 'react'

type BullseyeSimulatorConfigDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  config: BullseyeConfig
  seed: BullseyeDefaultChart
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
  seed,
  onSave,
}: BullseyeSimulatorConfigDialogProps) {
  const [draft, setDraft] = useState(config)
  const [draftValid, setDraftValid] = useState(true)

  useEffect(() => {
    if (open) setDraft(config)
  }, [open, config])

  function handleSave() {
    if (!draftValid) return
    onSave(draft)
    onOpenChange(false)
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
        <RingsBreakpointsFields
          mode="session"
          idPrefix="sim"
          rings={draft.rings}
          breakpoints={draft.breakpoints}
          seed={seed}
          onValidityChange={setDraftValid}
          onChange={(next) => setDraft({ ...draft, ...next })}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={!draftValid}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
