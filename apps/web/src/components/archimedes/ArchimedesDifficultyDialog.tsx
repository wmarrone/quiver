import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import type { ArchimedesLeverDefinition, ArchimedesLeverKey } from '@quiver/types'
import { ArchimedesDifficultyBadge, type ArchimedesDifficulty } from './ArchimedesLeverRow'

export type ArchimedesDifficultyDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  levers: readonly ArchimedesLeverDefinition[]
  difficulty: Record<ArchimedesLeverKey, ArchimedesDifficulty>
  diffLabels: Record<1 | 2 | 3 | 4 | 5, string>
  onChange: (key: ArchimedesLeverKey, value: ArchimedesDifficulty) => void
  onReset: () => void
}

export function ArchimedesDifficultyDialog({
  open,
  onOpenChange,
  levers,
  difficulty,
  diffLabels,
  onChange,
  onReset,
}: ArchimedesDifficultyDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86vh] overflow-y-auto sm:max-w-xl" showCloseButton>
        <DialogHeader>
          <DialogTitle>Difficulty settings</DialogTitle>
          <DialogDescription>
            How hard is each lever to change? These ratings apply across every tab and drive the
            effort-adjusted priority in Step 2. (1 = very easy … 5 = very hard.)
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col">
          {levers.map((m) => (
            <div
              key={m.key}
              className="border-border flex items-start gap-3 border-b py-2.5 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  <span>{m.label}</span>
                  <ArchimedesDifficultyBadge difficulty={difficulty[m.key]} labels={diffLabels} />
                </div>
                <p className="text-muted-foreground mt-1 text-xs">{m.help}</p>
              </div>
              <Select
                value={String(difficulty[m.key])}
                onValueChange={(v) =>
                  onChange(m.key, Number.parseInt(v, 10) as ArchimedesDifficulty)
                }
              >
                <SelectTrigger size="sm" className="w-[9.5rem] shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {([1, 2, 3, 4, 5] as const).map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n} — {diffLabels[n]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="outline" onClick={onReset}>
            Reset to defaults
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
