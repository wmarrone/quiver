import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'

const LABELS: Record<string, { outgoing?: string; incoming?: string }> = {
  portfolio: {
    outgoing: 'Add practice to portfolio',
    incoming: 'Set portfolio network',
  },
  franchise: {
    outgoing: 'Add franchised network',
    incoming: 'Link franchisor',
  },
  support_service: {
    outgoing: 'Add client organization',
    incoming: 'Link support service provider',
  },
  buying_group: {
    outgoing: 'Add covered network',
    incoming: 'Link buying group',
  },
  stakeholder: {
    outgoing: 'Add portfolio organization',
    incoming: 'Grant investor visibility',
  },
  holding: {
    outgoing: 'Add child network',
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
