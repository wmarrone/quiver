import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'

const LABELS: Record<string, { outgoing?: string; incoming?: string }> = {
  portfolio: {
    outgoing: 'Hold this clinic in portfolio',
    incoming: 'Set portfolio network (ownership)',
  },
  franchise: {
    outgoing: 'Franchise this network',
    incoming: 'Link franchisor brand program',
  },
  support_service: {
    outgoing: 'Add client under support contract',
    incoming: 'Link support service provider',
  },
  buying_group: {
    outgoing: 'Cover this network for purchasing',
    incoming: 'Link buying group',
  },
  stakeholder: {
    outgoing: 'Grant investor read-only visibility',
    incoming: 'Link investor for portfolio visibility',
  },
  holding: {
    outgoing: 'Add child network (regional / brand)',
    incoming: 'Set parent network',
  },
}

export function relationshipActionTitle(
  contextKey: string,
  direction: 'outgoing' | 'incoming',
): string {
  const side = direction === 'outgoing' ? 'outgoing' : 'incoming'
  const fromMap = LABELS[contextKey]?.[side]
  if (fromMap != null && fromMap.length > 0) {
    return fromMap
  }
  const ctxName = RELATIONSHIP_CONTEXT_BY_KEY.get(contextKey)?.name ?? contextKey
  return direction === 'outgoing' ? `Add ${ctxName} relationship` : `Link ${ctxName} relationship`
}
