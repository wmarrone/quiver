export type AcquisitionSellerPrincipal = {
  inviteId: number
  dealId: number
}

export function sellerPrincipalFromSession(session: {
  acqInviteId?: number
  acqDealId?: number
}): AcquisitionSellerPrincipal | null {
  if (session.acqInviteId == null || session.acqDealId == null) return null
  return { inviteId: session.acqInviteId, dealId: session.acqDealId }
}

export function writeSellerSession(
  session: { acqInviteId?: number; acqDealId?: number },
  principal: AcquisitionSellerPrincipal,
): void {
  session.acqInviteId = principal.inviteId
  session.acqDealId = principal.dealId
}

export function clearSellerSession(session: { acqInviteId?: number; acqDealId?: number }): void {
  delete session.acqInviteId
  delete session.acqDealId
}
