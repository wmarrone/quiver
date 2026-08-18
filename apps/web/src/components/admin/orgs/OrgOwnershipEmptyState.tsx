import { EmptyState } from '@/components/common/EmptyState'
import type { OrgCreationScenarioId, OrgRelationshipResponse, OrgResponse } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Network } from 'lucide-react'
import {
  canShowOrphanParentCta,
  deriveChildCreationActions,
  orgHasOwnershipChildren,
  orgHasOwnershipParent,
} from './childCreation'

type OrgOwnershipEmptyStateProps = {
  org: OrgResponse
  relationships: readonly OrgRelationshipResponse[]
  onCreateChild: (scenarioId: Extract<OrgCreationScenarioId, 'owned_clinic' | 'practice_group'>) => void
  onSetParent?: () => void
}

export function OrgOwnershipEmptyState({
  org,
  relationships,
  onCreateChild,
  onSetParent,
}: OrgOwnershipEmptyStateProps) {
  const createActions = deriveChildCreationActions(org)
  const hasChildren = orgHasOwnershipChildren(org, relationships)
  const hasParent = orgHasOwnershipParent(org, relationships)

  if (createActions.length > 0 && !hasChildren) {
    return (
      <EmptyState
        icon={Network}
        title={
          org.isPracticeGroup
            ? 'This practice group has no member practices yet.'
            : 'This network has no practices yet.'
        }
        description="Create a child from here so the parent edge is attached automatically."
      >
        <div className="flex flex-wrap justify-center gap-2">
          {createActions.map((action) => (
            <Button
              key={action.scenarioId}
              type="button"
              size="sm"
              onClick={() => onCreateChild(action.scenarioId)}
            >
              {action.title}
            </Button>
          ))}
        </div>
      </EmptyState>
    )
  }

  if (canShowOrphanParentCta(org) && !hasParent && onSetParent != null) {
    return (
      <EmptyState
        icon={Network}
        title={
          org.isPracticeGroup
            ? 'This practice group has no parent network yet.'
            : 'This practice is not in a network yet.'
        }
        description="Set a parent from an existing ownership network, or leave it standalone."
      >
        <Button type="button" size="sm" variant="outline" onClick={onSetParent}>
          Set parent network
        </Button>
      </EmptyState>
    )
  }

  return null
}
