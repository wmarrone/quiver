import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { EHR_SYSTEM_BY_KEY } from '@quiver/types'
import {
  allowlistEntriesForOrgs,
  createSageExportAllowlistService,
  publishableForOrg,
} from '../sageExportAllowlistService'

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

describe('allowlistEntriesForOrgs', () => {
  it('is the DTO map both list() and replace() must use', () => {
    const claims = new Map([['1333', 1]])
    expect(
      allowlistEntriesForOrgs(
        [
          { slug: 'zeta', name: 'Zeta', ehrSystem: suno, ehrPracticeId: '2001' },
          { slug: 'arrow', name: 'Arrow', ehrSystem: suno, ehrPracticeId: '1333' },
        ],
        claims,
      ),
    ).toEqual([
      { orgSlug: 'arrow', orgName: 'Arrow', ehrPracticeId: '1333', publishable: true },
      { orgSlug: 'zeta', orgName: 'Zeta', ehrPracticeId: '2001', publishable: false },
    ])
  })

  it('replace() returns that map for the orgs it loaded, not a second list() shape', async () => {
    const org = {
      id: 7,
      slug: 'arrow',
      name: 'Arrow',
      ehrSystem: suno,
      ehrPracticeId: '1333',
    }
    const repo = {
      find: async () => [org],
      save: async (v: unknown) => v,
      create: (v: unknown) => v,
    }
    const ds = {
      getRepository: () => repo,
      transaction: async (fn: (m: unknown) => Promise<unknown>) =>
        fn({
          getRepository: () => ({
            find: async () => [],
            save: async (v: unknown) => v,
            create: (v: unknown) => v,
          }),
        }),
    } as unknown as DataSource
    const res = await createSageExportAllowlistService(ds).replace(['arrow'], 1)
    expect(res).toEqual({
      entries: allowlistEntriesForOrgs([org], new Map([['1333', 1]])),
    })
  })
})
