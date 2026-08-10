import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { listInviteDomainsForOrg } from '../AuthDomainMembershipService'

describe('listInviteDomainsForOrg', () => {
  const getRawMany = vi.fn()
  const orderBy = vi.fn()
  const andWhere = vi.fn()
  const where = vi.fn()
  const select = vi.fn()
  const innerJoin = vi.fn()
  const createQueryBuilder = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    getRawMany.mockResolvedValue([])
    orderBy.mockReturnValue({ getRawMany })
    andWhere.mockReturnValue({ andWhere, orderBy })
    where.mockReturnValue({ andWhere, orderBy })
    select.mockReturnValue({ where })
    innerJoin.mockReturnValue({ select })
    createQueryBuilder.mockReturnValue({ innerJoin })
  })

  function dataSource(): DataSource {
    return {
      getRepository: () => ({ createQueryBuilder }),
    } as unknown as DataSource
  }

  it('returns active membership domains sorted by domain', async () => {
    getRawMany.mockResolvedValue([{ domain: 'a.example.com' }, { domain: 'b.example.com' }])
    const rows = await listInviteDomainsForOrg(dataSource(), 42)
    expect(createQueryBuilder).toHaveBeenCalledWith('m')
    expect(where).toHaveBeenCalledWith('m.orgId = :orgId', { orgId: 42 })
    expect(andWhere).toHaveBeenCalledWith('ad.syncStatus = :syncStatus', { syncStatus: 'active' })
    expect(andWhere).toHaveBeenCalledWith('ad.deactivatedAt IS NULL')
    expect(orderBy).toHaveBeenCalledWith('ad.domain', 'ASC')
    expect(rows).toEqual([{ domain: 'a.example.com' }, { domain: 'b.example.com' }])
  })

  it('returns empty when org has no invite domains', async () => {
    const rows = await listInviteDomainsForOrg(dataSource(), 7)
    expect(rows).toEqual([])
  })
})
