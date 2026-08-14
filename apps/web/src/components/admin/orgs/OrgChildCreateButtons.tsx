import type { OrgCreationScenarioId, OrgResponse } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { deriveChildCreationActions } from './childCreation'

type OrgChildCreateButtonsProps = {
  org: OrgResponse
  onCreate: (scenarioId: Extract<OrgCreationScenarioId, 'owned_clinic' | 'practice_group'>) => void
  size?: 'default' | 'sm'
}

export function OrgChildCreateButtons({
  org,
  onCreate,
  size = 'sm',
}: OrgChildCreateButtonsProps) {
  const actions = deriveChildCreationActions(org)
  if (actions.length === 0) {
    return null
  }
  return (
    <>
      {actions.map((action) => (
        <Button
          key={action.scenarioId}
          type="button"
          size={size}
          onClick={() => onCreate(action.scenarioId)}
        >
          {action.title}
        </Button>
      ))}
    </>
  )
}
