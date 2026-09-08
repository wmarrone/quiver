import { describe, expect, it } from 'vitest'
import { EHR_SYSTEM_BY_KEY } from '@quiver/types'
import { publishableForOrg } from '../sageExportAllowlistService'

const suno = EHR_SYSTEM_BY_KEY.get('suno')!.code

describe('publishableForOrg', () => {
  it('is false without a Suno practice id', () => {
    expect(publishableForOrg({ ehrSystem: null, ehrPracticeId: null }, new Map()).publishable).toBe(
      false,
    )
    expect(
      publishableForOrg({ ehrSystem: suno, ehrPracticeId: null }, new Map()).publishable,
    ).toBe(false)
  })

  it('is false when the practice id is claimed by more than one org', () => {
    const claims = new Map([['1333', 2]])
    expect(
      publishableForOrg({ ehrSystem: suno, ehrPracticeId: '1333' }, claims).publishable,
    ).toBe(false)
  })

  it('is true when exactly one org claims the Suno practice id', () => {
    const claims = new Map([['1333', 1]])
    expect(
      publishableForOrg({ ehrSystem: suno, ehrPracticeId: '1333' }, claims),
    ).toEqual({ ehrPracticeId: '1333', publishable: true })
  })
})
