import {
  isPracticeOrgTypeCode,
  ORG_TYPE_BY_CODE,
  RELATIONSHIP_CONTEXT_BY_KEY,
  type OrgCreationScenarioId,
  type OrgRelationshipResponse,
  type OrgResponse,
} from '@quiver/types'
import {
  deriveRelationshipCreationActions,
  type RelationshipCreationPreset,
} from './relationshipCreationActions'

const PORTFOLIO = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code

export type ChildCreationAction = {
  scenarioId: Extract<OrgCreationScenarioId, 'owned_clinic' | 'practice_group'>
  title: string
}

export function deriveChildCreationActions(org: OrgResponse): ChildCreationAction[] {
  if (org.deactivatedAt != null) {
    return []
  }
  if (ORG_TYPE_BY_CODE.get(org.type)?.key !== 'network') {
    return []
  }
  if (org.isPracticeGroup) {
    return [{ scenarioId: 'owned_clinic', title: 'Create member practice' }]
  }
  return [
    { scenarioId: 'owned_clinic', title: 'Create practice' },
    { scenarioId: 'practice_group', title: 'Create practice group' },
  ]
}

export function orgHasOwnershipParent(
  org: OrgResponse,
  relationships: readonly OrgRelationshipResponse[],
): boolean {
  return relationships.some(
    (r) =>
      r.deactivatedAt == null &&
      r.targetOrgId === org.id &&
      (r.context === PORTFOLIO || r.context === HOLDING),
  )
}

export function orgHasOwnershipChildren(
  org: OrgResponse,
  relationships: readonly OrgRelationshipResponse[],
): boolean {
  return relationships.some(
    (r) =>
      r.deactivatedAt == null &&
      r.sourceOrgId === org.id &&
      (r.context === PORTFOLIO || r.context === HOLDING),
  )
}

export function canShowOrphanParentCta(org: OrgResponse): boolean {
  if (org.deactivatedAt != null) {
    return false
  }
  return isPracticeOrgTypeCode(org.type) || org.isPracticeGroup
}

export function setParentAction(org: OrgResponse): RelationshipCreationPreset | null {
  if (org.deactivatedAt != null) {
    return null
  }
  const actions = deriveRelationshipCreationActions(org.type)
  if (isPracticeOrgTypeCode(org.type)) {
    return actions.find((a) => a.direction === 'incoming' && a.contextCode === PORTFOLIO) ?? null
  }
  if (ORG_TYPE_BY_CODE.get(org.type)?.key === 'network') {
    return actions.find((a) => a.direction === 'incoming' && a.contextCode === HOLDING) ?? null
  }
  return null
}
