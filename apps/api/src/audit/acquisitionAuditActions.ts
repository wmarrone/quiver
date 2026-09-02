export const ACQUISITION_AUDIT_ACTIONS = {
  create: 'acquisition_deal.create',
  update: 'acquisition_deal.update',
  advance: 'acquisition_deal.advance',
  moveBack: 'acquisition_deal.move_back',
  status: 'acquisition_deal.status',
  rofrCreate: 'acquisition_deal.rofr_create',
  rofrUpdate: 'acquisition_deal.rofr_update',
  ddUpdate: 'acquisition_deal.dd_update',
  invite: 'acquisition_deal.invite',
  revoke: 'acquisition_deal.revoke',
  sellerClaim: 'acquisition_deal.seller_claim',
  sellerPatch: 'acquisition_deal.seller_patch',
} as const

export const ACQUISITION_AUDIT_RESOURCE = 'acquisition_deal'
