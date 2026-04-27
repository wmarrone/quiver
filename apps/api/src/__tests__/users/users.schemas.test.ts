import { createUserRequestSchema, patchUserRequestSchema } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { parseBody, userCreateBodyLegacyKeys, userPatchBodyLegacyKeys } from '../../util/zodBody'

describe('user request schemas (Zod + parseBody)', () => {
  it('createUserRequestSchema normalizes email and defaults locationIds', () => {
    const r = parseBody(
      { email: '  Alice@EXAMPLE.com ', isAdmin: false },
      createUserRequestSchema,
      { baseLegacyKeys: userCreateBodyLegacyKeys },
    )
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.email).toBe('alice@example.com')
      expect(r.value.locationIds).toEqual([])
    }
  })

  it('rejects orgId in create body (friendly message)', () => {
    const r = parseBody(
      {
        email: 'a@b.co',
        isAdmin: false,
        orgId: 1,
      },
      createUserRequestSchema,
      { baseLegacyKeys: userCreateBodyLegacyKeys },
    )
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.message).toContain('orgId')
    }
  })

  it('rejects cognitoSub in create body', () => {
    const r = parseBody(
      {
        email: 'a@b.co',
        isAdmin: false,
        cognitoSub: 'x',
      },
      createUserRequestSchema,
      { baseLegacyKeys: userCreateBodyLegacyKeys },
    )
    expect(r.ok).toBe(false)
  })

  it('patchUserRequestSchema rejects cognito_sub', () => {
    const r = parseBody({ cognito_sub: 'x' }, patchUserRequestSchema, {
      baseLegacyKeys: userPatchBodyLegacyKeys,
    })
    expect(r.ok).toBe(false)
  })

  it('patchUserRequestSchema requires at least one field', () => {
    const r = parseBody({}, patchUserRequestSchema, { baseLegacyKeys: userPatchBodyLegacyKeys })
    expect(r.ok).toBe(false)
  })

  it('patchUserRequestSchema accepts firstName and lastName', () => {
    const r = parseBody({ firstName: '  Ann ', lastName: ' Lee ' }, patchUserRequestSchema, {
      baseLegacyKeys: userPatchBodyLegacyKeys,
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.firstName).toBe('Ann')
      expect(r.value.lastName).toBe('Lee')
    }
  })

  it('patchUserRequestSchema rejects empty firstName', () => {
    const r = parseBody({ firstName: '   ' }, patchUserRequestSchema, {
      baseLegacyKeys: userPatchBodyLegacyKeys,
    })
    expect(r.ok).toBe(false)
  })
})
