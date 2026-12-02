import {
  CARE_WORKSPACE_NOT_NEEDED_REASONS,
  type CareVisitWorkspaceStepKey,
  type CareVisitWorkspaceStepStatus,
} from '@quiver/types'
import { WORKSPACE_STEP_BY_KEY } from './stepRegistry'

export interface WorkspaceStepRailProps {
  steps: readonly CareVisitWorkspaceStepKey[]
  stepStatuses: Record<CareVisitWorkspaceStepKey, CareVisitWorkspaceStepStatus>
  activeStep: CareVisitWorkspaceStepKey
  onSelectStep: (step: CareVisitWorkspaceStepKey) => void
}

function formatStepStatusLabel(status: CareVisitWorkspaceStepStatus): string {
  if (status.status === 'done') return 'Done'
  if (status.status === 'not_needed') {
    return status.reason != null
      ? `Not needed today: ${CARE_WORKSPACE_NOT_NEEDED_REASONS[status.reason]}`
      : 'Not needed today'
  }
  return 'Not started'
}

/**
 * Clickable counseling step rail (QVR-268-AC2b, AC2d, Flo R2 P-6).
 * Every visible step — including `'not_needed'` — stays selectable and never locks the provider.
 */
export function WorkspaceStepRail({
  steps,
  stepStatuses,
  activeStep,
  onSelectStep,
}: WorkspaceStepRailProps) {
  return (
    <nav aria-label="Visit counseling steps" data-testid="workspace-step-rail">
      <ol className="flex flex-col gap-1.5">
        {steps.map((stepKey) => {
          const def = WORKSPACE_STEP_BY_KEY.get(stepKey)
          if (def == null) return null
          const status = stepStatuses[stepKey]
          const selected = stepKey === activeStep
          return (
            <li key={stepKey}>
              <button
                type="button"
                aria-current={selected ? 'step' : undefined}
                data-testid={`workspace-step-${stepKey}`}
                onClick={() => onSelectStep(stepKey)}
                className={`flex w-full flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                  selected
                    ? 'border-primary bg-accent font-medium'
                    : 'border-border bg-card hover:bg-accent/50'
                }`}
              >
                <span>{def.label}</span>
                <span className="text-muted-foreground text-xs">
                  {formatStepStatusLabel(status)}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
