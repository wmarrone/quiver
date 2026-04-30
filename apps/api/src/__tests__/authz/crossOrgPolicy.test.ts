import { describe, expect, it } from 'vitest'
import {
  accessAlongEdge,
  leastPermissive,
  morePermissive,
  rankAccess,
} from '../../services/authz/crossOrgPolicy'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const support = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

describe('accessAlongEdge', () => {
  it('hierarchical: source admin gets full to target', () => {
    const p = 1
    const t = 2
    expect(accessAlongEdge(p, t, p, t, portfolio, false, true)).toBe('full')
  })

  it('hierarchical: source non-admin gets read to target', () => {
    const p = 1
    const t = 2
    expect(accessAlongEdge(p, t, p, t, portfolio, false, false)).toBe('read')
  })

  it('hierarchical: target cannot read source (child up)', () => {
    const parent = 1
    const child = 2
    expect(accessAlongEdge(child, parent, parent, child, portfolio, false, true)).toBe(null)
  })

  it('hierarchical: HIPAA BA is restricted', () => {
    const p = 1
    const t = 2
    expect(accessAlongEdge(p, t, p, t, support, true, true)).toBe('restricted')
  })

  it('stakeholder: read from source to target for admin and non-admin; never full', () => {
    const a = 1
    const b = 2
    expect(accessAlongEdge(a, b, a, b, stakeholder, false, true)).toBe('read')
    expect(accessAlongEdge(a, b, a, b, stakeholder, false, false)).toBe('read')
  })

  it('stakeholder: not from target to source', () => {
    const a = 1
    const b = 2
    expect(accessAlongEdge(b, a, a, b, stakeholder, false, false)).toBe(null)
  })

  it('stakeholder: rejects HIPAA BA flag on edge', () => {
    const a = 1
    const b = 2
    expect(accessAlongEdge(a, b, a, b, stakeholder, true, true)).toBe(null)
  })
})

describe('morePermissive', () => {
  it('picks the stronger access level', () => {
    expect(morePermissive('read', 'full')).toBe('full')
    expect(morePermissive('restricted', 'read')).toBe('read')
    expect(rankAccess('full')).toBeGreaterThan(rankAccess('read'))
  })
})

describe('leastPermissive', () => {
  it('picks the weaker access level (multi-hop weakest link)', () => {
    expect(leastPermissive('read', 'full')).toBe('read')
    expect(leastPermissive('restricted', 'read')).toBe('restricted')
  })
})
