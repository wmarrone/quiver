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

export function clearGuestSession(session: {
  guestGrantId?: number
  workflowAssignmentId?: number
  ownerOrgId?: number
  verifiedAt?: string
  kiosk?: boolean
}): void {
  delete session.guestGrantId
  delete session.workflowAssignmentId
  delete session.ownerOrgId
  delete session.verifiedAt
  delete session.kiosk
}
