import { OrgForm } from '@/components/admin/orgs/OrgForm'
import {
  ADVANCED_ORG_CREATION_SCENARIO,
  allowedTypesForScenario,
  ORG_CREATION_SCENARIOS,
  recommendedTypeCode,
  type OrgCreationScenario,
} from '@/components/admin/orgs/orgCreationScenarios'
import { Button } from '@quiver/core-ui/components/ui/button'
import { useState } from 'react'

type OrgCreateWizardProps = {
  onSuccess: () => void
  onCancel?: () => void
}

export function OrgCreateWizard({ onSuccess, onCancel }: OrgCreateWizardProps) {
  const [scenario, setScenario] = useState<OrgCreationScenario | null>(null)

  if (scenario == null) {
    return (
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">What are you setting up?</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Pick a scenario to constrain the org type and get the right follow-up steps. Use
            Advanced only when you already know the exact type.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ORG_CREATION_SCENARIOS.map((s) => {
            const allowed = allowedTypesForScenario(s)
            const typeHint =
              allowed.length === 1 ? allowed[0]!.name : allowed.map((t) => t.name).join(' or ')
            return (
              <button
                key={s.id}
                type="button"
                className="hover:bg-muted/50 flex flex-col items-start gap-1 rounded-md border p-4 text-left transition-colors"
                onClick={() => setScenario(s)}
              >
                <span className="font-medium">{s.title}</span>
                <span className="text-muted-foreground text-sm">{s.summary}</span>
                <span className="text-muted-foreground mt-1 text-xs">Creates: {typeHint}</span>
              </button>
            )
          })}
        </div>
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setScenario(ADVANCED_ORG_CREATION_SCENARIO)}
          >
            Advanced
          </Button>
          {onCancel != null ? (
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
        </div>
      </div>
    )
  }

  const typeCode = recommendedTypeCode(scenario)
  const allowedTypes = allowedTypesForScenario(scenario)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
            Scenario
          </p>
          <h2 className="text-lg font-semibold tracking-tight">{scenario.title}</h2>
          <p className="text-muted-foreground text-sm">
            <span className="text-foreground font-medium">Use when:</span> {scenario.useWhen}
          </p>
          <p className="text-muted-foreground text-sm">
            <span className="text-foreground font-medium">Don’t use when:</span>{' '}
            {scenario.dontUseWhen}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => setScenario(null)}>
          Change scenario
        </Button>
      </div>
      <OrgForm
        key={scenario.id}
        mode="create"
        initialType={typeCode ?? undefined}
        allowedTypes={[...allowedTypes]}
        initialIsPracticeGroup={scenario.isPracticeGroup === true}
        followUps={scenario.followUps}
        onSuccess={onSuccess}
        onCancel={onCancel}
      />
    </div>
  )
}
