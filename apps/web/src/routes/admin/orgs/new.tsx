import { OrgCreateWizard } from '@/components/admin/orgs/OrgCreateWizard'
import { Button } from '@quiver/core-ui/components/ui/button'
import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

export default function AdminOrgNewRoute() {
  const navigate = useNavigate()
  const [canChangeScenario, setCanChangeScenario] = useState(false)
  const resetScenarioRef = useRef<(() => void) | null>(null)

  const onChangeScenarioReady = useCallback((fn: (() => void) | null) => {
    resetScenarioRef.current = fn
    setCanChangeScenario(fn != null)
  }, [])

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">New organization</h1>
        <div className="flex items-center gap-2">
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
          <Button type="button" variant="outline" onClick={() => navigate('/admin/orgs')}>
            Back to list
          </Button>
        </div>
      </div>
      <OrgCreateWizard
        hideChangeScenarioButton
        onChangeScenarioReady={onChangeScenarioReady}
        onSuccess={(org) => navigate(`/admin/orgs/${org.slug}`)}
        onCancel={() => navigate('/admin/orgs')}
      />
    </div>
  )
}
