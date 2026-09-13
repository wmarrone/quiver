import { SAGE_BILLING_KINDS } from '@quiver/types'

const BILLING_KIND_SET = new Set<string>(SAGE_BILLING_KINDS)

export type FeedParentKind = 'patient' | 'sale'

/** Appointment/sale wait on patient; billing children wait on sale; patient/HA have none. */
export function parentKindFor(kind: string): FeedParentKind | null {
  if (kind === 'appointment' || kind === 'sale') return 'patient'
  if (BILLING_KIND_SET.has(kind) && kind !== 'sale') return 'sale'
  return null
}
