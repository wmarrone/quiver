export class AcquisitionDealNotFoundError extends Error {
  constructor(message = 'Deal not found') {
    super(message)
    this.name = 'AcquisitionDealNotFoundError'
  }
}

export class AcquisitionDealRuleError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'AcquisitionDealRuleError'
    this.code = code
  }
}

export class AcquisitionSellerForbiddenError extends Error {
  constructor(message = 'Sellers cannot change this field') {
    super(message)
    this.name = 'AcquisitionSellerForbiddenError'
  }
}

export class AcquisitionInviteInvalidError extends Error {
  constructor(message = 'This link is no longer available') {
    super(message)
    this.name = 'AcquisitionInviteInvalidError'
  }
}
