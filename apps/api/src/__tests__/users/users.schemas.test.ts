import { describe, expect, it } from 'vitest'
import { parseCreateUserBody, parsePatchUserBody } from '../../schemas/users'

describe('users schemas', () => {
  it('parseCreateUserBody normalizes email and defaults locationIds', () => {
    const r = parseCreateUserBody({ email: '  Alice@EXAMPLE.com ', isAdmin: false })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.email).toBe('alice@example.com')
      expect(r.value.locationIds).toEqual([])
    }
  })

  it('parseCreateUserBody rejects orgId', () => {
    const r = parseCreateUserBody({
      email: 'a@b.co',
      isAdmin: false,
      orgId: 1,
    })
    expect(r.ok).toBe(false)
  })

  it('parseCreateUserBody rejects cognitoSub', () => {
    const r = parseCreateUserBody({
      email: 'a@b.co',
      isAdmin: false,
      cognitoSub: 'x',
    })
    expect(r.ok).toBe(false)
  })

  it('parsePatchUserBody rejects cognito_sub', () => {
    const r = parsePatchUserBody({ cognito_sub: 'x' })
    expect(r.ok).toBe(false)
  })

  it('parsePatchUserBody requires at least one field', () => {
    const r = parsePatchUserBody({})
    expect(r.ok).toBe(false)
  })

  it('parsePatchUserBody accepts firstName and lastName', () => {
    const r = parsePatchUserBody({ firstName: '  Ann ', lastName: ' Lee ' })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.firstName).toBe('Ann')
      expect(r.value.lastName).toBe('Lee')
    }
  })

  it('parsePatchUserBody rejects empty firstName', () => {
    const r = parsePatchUserBody({ firstName: '   ' })
    expect(r.ok).toBe(false)
  })
})
