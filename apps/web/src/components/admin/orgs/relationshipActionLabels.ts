import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'

const LABELS: Record<string, { outgoing?: string; incoming?: string }> = {
  portfolio: {
    outgoing: 'Link existing practice',
    incoming: 'Set parent network',
  },
  support_service: {
    outgoing: 'Link existing client',
    incoming: 'Link support service provider',
  },
  stakeholder: {
    outgoing: 'Link investor visibility',
    incoming: 'Link investor for portfolio visibility',
  },
  holding: {
    outgoing: 'Link existing child network',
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
