import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { resolveMergedOrgAdmission } from '../../authz/mergedOrgAdmission'
import { readableOpsScope, resolveReadableOpsScopeOrgIds } from '../readableOpsScope'
import { resolveOpsScope } from '../resolveOpsScope'

vi.mock('../resolveOpsScope', () => ({ resolveOpsScope: vi.fn() }))
vi.mock('../../authz/mergedOrgAdmission', () => ({ resolveMergedOrgAdmission: vi.fn() }))

const practice = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const network = ORG_TYPE_BY_KEY.get('network')!.code
const db = {} as DataSource

function org(id: number, type = practice) {
  return { id, slug: `o${id}`, name: `Org ${id}`, type, ehrSystem: null, ehrPracticeId: null }
}

describe('readable ops scope', () => {
  beforeEach(() => {
    vi.mocked(resolveOpsScope).mockReset()
    vi.mocked(resolveMergedOrgAdmission).mockReset()
  })

  it('returns the effective org when the operations walk finds nothing', async () => {
    vi.mocked(resolveOpsScope).mockResolvedValue(null)
    const principal = testPrincipal({ userId: 1, orgId: 4, effectiveOrgId: 4 })
    expect(await readableOpsScope(db, principal)).toBeNull()
    expect(await resolveReadableOpsScopeOrgIds(db, principal)).toEqual([4])
  })

  it('walks the effective org when the home org is different', async () => {
    vi.mocked(resolveOpsScope).mockResolvedValue(null)
    const principal = testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 40, isCrossOrg: true })
    expect(await readableOpsScope(db, principal)).toBeNull()
    expect(resolveOpsScope).toHaveBeenCalledWith(db, 40)
  })

  it('keeps an admitted practice, drops a stakeholder path, and counts one practice home', async () => {
    vi.mocked(resolveOpsScope).mockResolvedValue({
      self: org(4),
      practices: [org(5), org(6)],
      coverageNetworks: [],
      scopeOrgIds: [4, 5, 6],
      canOwnNetworkScope: false,
      operationalScopeOrgCount: 2,
    } as never)
    vi.mocked(resolveMergedOrgAdmission).mockImplementation(async (_db, input) => {
      if (input.targetOrgId === 5) {
        return {
          admission: { stakeholderReadOnly: false },
          tree: { nodesByOrgId: new Map() },
        } as never
      }
      if (input.targetOrgId === 6) {
        return { admission: { stakeholderReadOnly: true }, tree: null } as never
      }
      return { admission: null, tree: { nodesByOrgId: new Map() } } as never
    })
    const principal = testPrincipal({ userId: 1, orgId: 4, effectiveOrgId: 4, orgType: practice })
    const scope = await readableOpsScope(db, principal)
    expect(scope!.practices.map((row) => row.id)).toEqual([5])
    expect(scope!.scopeOrgIds).toEqual([4, 5])
    expect(scope!.operationalScopeOrgCount).toBe(1)
    expect(principal.homeFinancialTree).not.toBeNull()
  })

  it('uses a tree that is already loaded and counts a network by its practices', async () => {
    vi.mocked(resolveOpsScope).mockResolvedValue({
      self: org(1, network),
      practices: [org(2)],
      coverageNetworks: [],
      scopeOrgIds: [1, 2],
      canOwnNetworkScope: true,
      operationalScopeOrgCount: 1,
    } as never)
    vi.mocked(resolveMergedOrgAdmission).mockResolvedValue({
      admission: null,
      tree: null,
    } as never)
    const principal = testPrincipal({ userId: 1, orgId: 1, effectiveOrgId: 1, orgType: network })
    principal.homeFinancialTree = { nodesByOrgId: new Map() } as never
    const scope = await readableOpsScope(db, principal)
    expect(scope!.practices).toEqual([])
    expect(scope!.operationalScopeOrgCount).toBe(0)
    expect(resolveMergedOrgAdmission).toHaveBeenCalledTimes(1)
  })
})
