import { OrgCreateWizard } from '@/components/admin/orgs/OrgCreateWizard'
import { OrgList } from '@/components/admin/orgs/OrgList'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

export default function AdminOrgsListRoute() {
  const [createOpen, setCreateOpen] = useState(false)
  const [canChangeScenario, setCanChangeScenario] = useState(false)
  const resetScenarioRef = useRef<(() => void) | null>(null)
  const navigate = useNavigate()

  const onChangeScenarioReady = useCallback((fn: (() => void) | null) => {
    resetScenarioRef.current = fn
    setCanChangeScenario(fn != null)
  }, [])

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Organizations</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Search, filter, and open an organization to manage details and relationships.
        </p>
      </div>
      <OrgList onCreateClick={() => setCreateOpen(true)} />
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open)
          if (!open) {
            setCanChangeScenario(false)
            resetScenarioRef.current = null
          }
        }}
      >
        <DialogContent className="max-h-[min(90vh,920px)] max-w-[min(96vw,1100px)] overflow-y-auto sm:max-w-5xl">
          <DialogHeader className="flex flex-row items-start justify-between gap-4 pr-10">
            <div className="space-y-1.5">
              <DialogTitle>New organization</DialogTitle>
              <DialogDescription>
                Create an organization and how it will interact with other orgs.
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
          {createOpen ? (
            <OrgCreateWizard
              hideChangeScenarioButton
              onChangeScenarioReady={onChangeScenarioReady}
              onSuccess={(org) => {
                setCreateOpen(false)
                navigate(`/admin/orgs/${org.slug}`)
              }}
              onCancel={() => setCreateOpen(false)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
