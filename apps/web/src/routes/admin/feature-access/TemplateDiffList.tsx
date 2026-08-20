import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import type { FeatureTemplateDiffRow } from '@quiver/types'
import { partitionTemplateDiff } from './buildOverridesState'

export function TemplateDiffList({ changes }: { changes: readonly FeatureTemplateDiffRow[] }) {
  const { turnOns, turnOffs } = partitionTemplateDiff(changes)
  if (turnOns.length === 0 && turnOffs.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        This organization already matches the type template.
      </p>
    )
  }
  return (
    <div className="text-muted-foreground max-h-48 space-y-3 overflow-auto text-sm">
      {turnOns.length > 0 ? (
        <div>
          <h3 className="text-foreground font-medium">Will turn on</h3>
          <ul className="mt-1 list-disc pl-5">
            {turnOns.map((c) => (
              <li key={`on:${c.roleKey}:${c.featureKey}`}>
                {c.featureKey} · {c.roleKey}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {turnOffs.length > 0 ? (
        <div>
          <h3 className="text-foreground font-medium">Will turn off</h3>
          <ul className="mt-1 list-disc pl-5">
            {turnOffs.map((c) => (
              <li key={`off:${c.roleKey}:${c.featureKey}`}>
                {c.featureKey} · {c.roleKey}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

export type TemplateDialogMode = 'inspect' | 'apply'

export function TemplateApplyDialog({
  open,
  onOpenChange,
  mode,
  orgName,
  changes,
  loading,
  error,
  applying,
  onApply,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: TemplateDialogMode
  orgName: string
  changes: readonly FeatureTemplateDiffRow[]
  loading: boolean
  error: boolean
  applying: boolean
  onApply: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{mode === 'inspect' ? 'Template diff' : 'Apply template'}</DialogTitle>
          <DialogDescription>
            {mode === 'inspect'
              ? `Cells where ${orgName}'s live grants differ from the current type template.`
              : `Replace ${orgName}'s checklist with the current type template. Cells that will turn on and turn off are listed below.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading diff…</p>
          ) : error ? (
            <p className="text-destructive text-sm">Could not load the template diff.</p>
          ) : (
            <TemplateDiffList changes={changes} />
          )}
          {mode === 'apply' ? (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="secondary"
                disabled={applying || loading}
                onClick={onApply}
              >
                {applying ? 'Applying…' : 'Apply template to this org'}
              </Button>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
