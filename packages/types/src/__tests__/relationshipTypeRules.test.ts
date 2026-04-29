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

const owner = RELATIONSHIP_CONTEXT_BY_KEY.get('owner')!.code
const franchise = RELATIONSHIP_CONTEXT_BY_KEY.get('franchise')!.code
const supportCtx = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

describe('validatePairing', () => {
  it('accepts owner network → practice', () => {
    expect(validatePairing(network, owner, aud)).toEqual({ ok: true })
  })

  it('rejects owner practice → network', () => {
    const r = validatePairing(aud, owner, network)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.message).toContain('Owner')
    }
  })

  it('accepts franchise franchisor → practice', () => {
    expect(validatePairing(franchisor, franchise, aud)).toEqual({ ok: true })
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
    expect(validatePairing(999, owner, aud).ok).toBe(false)
  })

  it('rejects platform as owner source', () => {
    const r = validatePairing(platform, owner, aud)
    expect(r.ok).toBe(false)
  })
})

describe('allowedContextCodesForOrgTypes', () => {
  it('returns owner for network→aud', () => {
    expect(allowedContextCodesForOrgTypes(network, aud)).toContain(owner)
  })

  it('returns stakeholder for investor→network', () => {
    expect(allowedContextCodesForOrgTypes(investor, network)).toContain(stakeholder)
  })

  it('returns empty for unrelated pair', () => {
    expect(allowedContextCodesForOrgTypes(buying, investor)).toEqual([])
  })
})
