import type { GuestPrincipal } from '../../types/guestPrincipal'

export function isGuestVerified(principal: GuestPrincipal): boolean {
  return principal.verifiedAt != null
}

export function guestPrincipalFromSession(session: {
  guestGrantId?: number
  workflowAssignmentId?: number
  ownerOrgId?: number
  verifiedAt?: string
  kiosk?: boolean
}): GuestPrincipal | null {
  if (
    session.guestGrantId == null ||
    session.workflowAssignmentId == null ||
    session.ownerOrgId == null
  ) {
    return null
  }
  return {
    grantId: session.guestGrantId,
    assignmentId: session.workflowAssignmentId,
    ownerOrgId: session.ownerOrgId,
    verifiedAt: session.verifiedAt != null ? new Date(session.verifiedAt) : null,
    kiosk: session.kiosk === true,
  }
}

export function writeGuestSession(
  session: {
    guestGrantId?: number
    workflowAssignmentId?: number
    ownerOrgId?: number
    verifiedAt?: string
    kiosk?: boolean
  },
  principal: GuestPrincipal,
): void {
  session.guestGrantId = principal.grantId
  session.workflowAssignmentId = principal.assignmentId
  session.ownerOrgId = principal.ownerOrgId
  session.verifiedAt = principal.verifiedAt?.toISOString()
  session.kiosk = principal.kiosk
}

export type MarketingGuestSessionFields = {
  guestPurpose?: 'workflow' | 'marketing_support_list'
  marketingGrantId?: number
  marketingGrantSlug?: string
  ownerOrgId?: number
  verifiedAt?: string
  guestGrantId?: number
  workflowAssignmentId?: number
  kiosk?: boolean
}

export function writeMarketingGuestSession(
  session: MarketingGuestSessionFields,
  principal: { grantId: number; grantSlug: string; ownerOrgId: number; verifiedAt: Date | null },
): void {
  delete session.guestGrantId
  delete session.workflowAssignmentId
  delete session.kiosk
  session.guestPurpose = 'marketing_support_list'
  session.marketingGrantId = principal.grantId
  session.marketingGrantSlug = principal.grantSlug
  session.ownerOrgId = principal.ownerOrgId
  if (principal.verifiedAt != null) session.verifiedAt = principal.verifiedAt.toISOString()
  else delete session.verifiedAt
}

export function marketingGuestFromSession(session: MarketingGuestSessionFields): {
  grantId: number
  grantSlug: string
  ownerOrgId: number
  verifiedAt: Date | null
} | null {
  if (
    session.guestPurpose !== 'marketing_support_list' ||
    session.marketingGrantId == null ||
    session.marketingGrantSlug == null ||
    session.ownerOrgId == null
  ) {
    return null
  }
  return {
    grantId: session.marketingGrantId,
    grantSlug: session.marketingGrantSlug,
    ownerOrgId: session.ownerOrgId,
    verifiedAt: session.verifiedAt != null ? new Date(session.verifiedAt) : null,
  }
}

export function clearGuestSession(session: MarketingGuestSessionFields): void {
  delete session.guestGrantId
  delete session.workflowAssignmentId
  delete session.ownerOrgId
  delete session.verifiedAt
  delete session.kiosk
  delete session.guestPurpose
  delete session.marketingGrantId
  delete session.marketingGrantSlug
}
