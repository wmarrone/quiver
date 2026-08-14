import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY } from '../orgTypes.js'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '../relationshipContexts.js'
import { allowedContextCodesForOrgTypes, validatePairing } from '../relationshipTypeRules.js'

const network = ORG_TYPE_BY_KEY.get('network')!.code
const aud = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const support = ORG_TYPE_BY_KEY.get('support_service')!.code
const investor = ORG_TYPE_BY_KEY.get('investor')!.code
const platform = ORG_TYPE_BY_KEY.get('platform')!.code

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const supportCtx = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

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

  it('rejects retired franchise and buying_group contexts', () => {
    const franchise = validatePairing(network, 1, aud)
    expect(franchise.ok).toBe(false)
    if (!franchise.ok) {
      expect(franchise.message).toContain('relationship context is not valid')
    }
    const buyingGroup = validatePairing(network, 3, aud)
    expect(buyingGroup.ok).toBe(false)
    if (!buyingGroup.ok) {
      expect(buyingGroup.message).toContain('relationship context is not valid')
    }
  })

  it('rejects retired buying_group and franchisor org types', () => {
    const asSource = validatePairing(4, portfolio, aud)
    expect(asSource.ok).toBe(false)
    if (!asSource.ok) {
      expect(asSource.message).toContain('invalid organization type')
    }
    const asTarget = validatePairing(network, portfolio, 6)
    expect(asTarget.ok).toBe(false)
    if (!asTarget.ok) {
      expect(asTarget.message).toContain('invalid organization type')
    }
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

  it('returns empty for unrelated pair', () => {
    expect(allowedContextCodesForOrgTypes(support, investor)).toEqual([])
  })
})
