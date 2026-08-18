import { OrgCreateWizard } from '@/components/admin/orgs/OrgCreateWizard'
import { scenariosForParent } from '@/components/admin/orgs/orgCreationScenarios'
import type { OrgCreationScenarioId, OrgResponse } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { useCallback, useMemo, useRef, useState } from 'react'

type OrgCreateFromParentDialogProps = {
  parent: OrgResponse
  open: boolean
  onOpenChange: (open: boolean) => void
  initialScenarioId?: Extract<OrgCreationScenarioId, 'owned_clinic' | 'practice_group'>
  onCreated: (org: OrgResponse) => void
}

export function dialogTitleForParentCreate(
  parent: OrgResponse,
  scenarioId: OrgCreationScenarioId | undefined,
): string {
  if (scenarioId === 'practice_group') {
    return `New practice group in ${parent.name}`
  }
  if (scenarioId === 'owned_clinic') {
    return parent.isPracticeGroup
      ? `New member practice in ${parent.name}`
      : `New practice in ${parent.name}`
  }
  return `New organization in ${parent.name}`
}

export function OrgCreateFromParentDialog({
  parent,
  open,
  onOpenChange,
  initialScenarioId,
  onCreated,
}: OrgCreateFromParentDialogProps) {
  const [canChangeScenario, setCanChangeScenario] = useState(false)
  const [activeScenarioId, setActiveScenarioId] = useState<OrgCreationScenarioId | undefined>(
    initialScenarioId,
  )
  const resetScenarioRef = useRef<(() => void) | null>(null)
  const available = useMemo(() => scenariosForParent(parent), [parent])
  const title = dialogTitleForParentCreate(
    parent,
    activeScenarioId ?? (available.length === 1 ? available[0]?.id : undefined),
  )

  const onChangeScenarioReady = useCallback((fn: (() => void) | null) => {
    resetScenarioRef.current = fn
    setCanChangeScenario(fn != null)
  }, [])

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) {
          setCanChangeScenario(false)
          resetScenarioRef.current = null
          setActiveScenarioId(initialScenarioId)
        }
      }}
    >
      <DialogContent className="max-h-[min(90vh,920px)] max-w-[min(96vw,1100px)] overflow-y-auto sm:max-w-5xl">
        <DialogHeader className="flex flex-row items-start justify-between gap-4 pr-10">
          <div className="space-y-1.5">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {parent.name} will be attached as the parent automatically.
            </DialogDescription>
          </div>
          {canChangeScenario ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => resetScenarioRef.current?.()}
            >
              Change scenario
            </Button>
          ) : null}
        </DialogHeader>
        {open ? (
          <OrgCreateWizard
            hideChangeScenarioButton
            onChangeScenarioReady={onChangeScenarioReady}
            launch={{ source: 'parent', parent, initialScenarioId }}
            onScenarioChange={(s) => {
              setActiveScenarioId(s?.id)
            }}
            onSuccess={onCreated}
            onCancel={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
