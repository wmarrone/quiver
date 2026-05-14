import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY } from '../orgTypes.js'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '../relationshipContexts.js'
import { allowedContextCodesForOrgTypes, validatePairing } from '../relationshipTypeRules.js'

const network = ORG_TYPE_BY_KEY.get('network')!.code
const aud = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const franchisor = ORG_TYPE_BY_KEY.get('franchisor')!.code
const support = ORG_TYPE_BY_KEY.get('support_service')!.code
const buying = ORG_TYPE_BY_KEY.get('buying_group')!.code
const investor = ORG_TYPE_BY_KEY.get('investor')!.code
const platform = ORG_TYPE_BY_KEY.get('platform')!.code

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const franchise = RELATIONSHIP_CONTEXT_BY_KEY.get('franchise')!.code
const supportCtx = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const buyingGroupCtx = RELATIONSHIP_CONTEXT_BY_KEY.get('buying_group')!.code

describe('validatePairing', () => {
  it('accepts portfolio network → practice', () => {
    expect(validatePairing(network, portfolio, aud)).toEqual({ ok: true })
  })

  it('rejects portfolio practice → network', () => {
    const r = validatePairing(aud, portfolio, network)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.message).toContain('Portfolio')
    }
  })

  it('accepts franchise franchisor → network', () => {
    expect(validatePairing(franchisor, franchise, network)).toEqual({ ok: true })
  })

  it('rejects franchise franchisor → practice', () => {
    const r = validatePairing(franchisor, franchise, aud)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.message).toContain('Franchise')
    }
  })

  it('accepts buying_group → network', () => {
    expect(validatePairing(buying, buyingGroupCtx, network)).toEqual({ ok: true })
  })

  it('rejects buying_group → practice', () => {
    const r = validatePairing(buying, buyingGroupCtx, aud)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.message).toContain('Buying group')
    }
  })

  it('accepts support_service → network', () => {
    expect(validatePairing(support, supportCtx, network)).toEqual({ ok: true })
  })

  it('accepts stakeholder investor → network', () => {
    const r = validatePairing(investor, stakeholder, network)
    expect(r).toEqual({ ok: true, forbidsHipaaBa: true })
  })

  it('rejects stakeholder non-investor → practice', () => {
    const r = validatePairing(network, stakeholder, aud)
    expect(r.ok).toBe(false)
  })

  it('rejects invalid org type codes', () => {
    expect(validatePairing(999, portfolio, aud).ok).toBe(false)
  })

  it('rejects platform as portfolio source', () => {
    const r = validatePairing(platform, portfolio, aud)
    expect(r.ok).toBe(false)
  })
})

describe('allowedContextCodesForOrgTypes', () => {
  it('returns portfolio for network→aud', () => {
    expect(allowedContextCodesForOrgTypes(network, aud)).toContain(portfolio)
  })

  it('returns stakeholder for investor→network', () => {
    expect(allowedContextCodesForOrgTypes(investor, network)).toContain(stakeholder)
  })

  it('returns franchise for franchisor→network', () => {
    expect(allowedContextCodesForOrgTypes(franchisor, network)).toContain(franchise)
  })

  it('returns buying_group for buying_group→network', () => {
    expect(allowedContextCodesForOrgTypes(buying, network)).toContain(buyingGroupCtx)
  })

  it('returns empty for unrelated pair', () => {
    expect(allowedContextCodesForOrgTypes(buying, investor)).toEqual([])
  })
})
