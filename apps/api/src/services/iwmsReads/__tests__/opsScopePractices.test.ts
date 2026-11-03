import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { resolveOpsScope } from '../../operational/resolveOpsScope'
import { listOpsScopePractices } from '../opsScopePractices'

vi.mock('../../operational/resolveOpsScope', () => ({
  resolveOpsScope: vi.fn(),
}))

const self = { id: 4, slug: 'prac4', name: 'Main', type: 1, ehrSystem: null, ehrPracticeId: null }
const dataSource = {} as DataSource
const principal = testPrincipal({ userId: 1, orgId: 4 })

describe('ops scope practices read', () => {
  it('returns 404 when the effective org is missing', async () => {
    vi.mocked(resolveOpsScope).mockResolvedValueOnce(null)
    const result = await listOpsScopePractices(dataSource, principal, {})
    expect(result).toEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Organization not found',
    })
  })

  it('surfaces self when the effective org is a practice', async () => {
    vi.mocked(resolveOpsScope).mockResolvedValueOnce({
      self,
      practices: [],
      coverageNetworks: [],
      scopeOrgIds: [4],
      canOwnNetworkScope: false,
      operationalScopeOrgCount: 1,
    })
    const result = await listOpsScopePractices(dataSource, principal, {})
    expect(result).toEqual({
      kind: 'ok',
      body: {
        practices: [
          {
            orgId: 4,
            orgSlug: 'prac4',
            name: 'Main',
            ehrSystem: null,
            ehrPracticeId: null,
            isSelf: true,
          },
        ],
        selfOrgId: 4,
        selfOrgSlug: 'prac4',
        selfName: 'Main',
        canOwnNetworkScope: false,
        operationalScopeOrgCount: 1,
      },
    })
  })
})
