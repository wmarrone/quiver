export const VCP_PLAN_STATUSES = ['draft', 'in_review', 'approved', 'active', 'closed'] as const

export type VcpPlanStatus = (typeof VCP_PLAN_STATUSES)[number]

export function isVcpPlanStatus(value: string): value is VcpPlanStatus {
  return (VCP_PLAN_STATUSES as readonly string[]).includes(value)
}

/** Allowed status transitions for Value Creation Plans. */
export const VCP_PLAN_STATUS_TRANSITIONS: Readonly<
  Record<VcpPlanStatus, readonly VcpPlanStatus[]>
> = {
  draft: ['in_review', 'approved'],
  in_review: ['draft', 'approved'],
  approved: ['draft', 'active'],
  active: ['closed'],
  closed: [],
}

export function canTransitionVcpPlanStatus(from: VcpPlanStatus, to: VcpPlanStatus): boolean {
  return VCP_PLAN_STATUS_TRANSITIONS[from].includes(to)
}

export const VCP_PLAN_KINDS = ['calculator', 'planner'] as const

export type VcpPlanKind = (typeof VCP_PLAN_KINDS)[number]

export function isVcpPlanKind(value: string): value is VcpPlanKind {
  return (VCP_PLAN_KINDS as readonly string[]).includes(value)
}
