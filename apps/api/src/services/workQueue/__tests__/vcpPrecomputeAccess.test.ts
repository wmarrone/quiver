import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { Org } from '../../../entities/Org'
import { User } from '../../../entities/User'
import { buildPrincipalForUser } from '../../auth/buildPrincipalForUser'
import { recheckVcpPrecomputeRequester } from '../vcpPrecomputeAccess'

vi.mock('../../auth/buildPrincipalForUser', () => ({
  buildPrincipalForUser: vi.fn(),
}))

const org = { id: 4, deactivatedAt: null }
const user = { id: 9, orgId: 1, org: { id: 1, deactivatedAt: null } }

function dataSource(): DataSource {
  return {
    getRepository(entity: object) {
      if (entity === Org) return { findOne: async () => org }
      if (entity === User) return { findOne: async () => user }
      throw new Error('unexpected repository')
    },
  } as unknown as DataSource
}

describe('vcp precompute access', () => {
  beforeEach(() => {
    vi.mocked(buildPrincipalForUser).mockReset()
  })

  it('reports requester_not_member when the strict membership is gone', async () => {
    vi.mocked(buildPrincipalForUser).mockImplementation(async (_db, _user, opts) => {
      if (opts?.strict === true) return { kind: 'miss' }
      return {
        kind: 'ok',
        principal: {
          isAdmin: false,
          orgType: 2,
          effectiveOrgId: 1,
          nonclinicalScope: { kind: 'unrestricted' },
        },
      } as never
    })
    const result = await recheckVcpPrecomputeRequester(dataSource(), {
      origin: 'timezone-save',
      userId: 9,
      orgId: 4,
      actingAsUserId: null,
    })
    expect(result).toEqual({ ok: false, reason: 'requester_not_member' })
    expect(buildPrincipalForUser).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      activeOrgId: 4,
      strict: true,
    })
  })
})
