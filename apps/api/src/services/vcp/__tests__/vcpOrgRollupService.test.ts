import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FindOperator } from 'typeorm'
import { HIERARCHICAL_CONTEXTS } from '@quiver/types'
import { VcpOrgRollupService } from '../vcpOrgRollupService'

function isNullOperator(value: unknown): boolean {
  return value instanceof FindOperator && value.type === 'isNull'
}

const AUD_PRACTICE = 2
const ENT_PRACTICE = 3
const NETWORK = 1

function makeOrg(id: number, type: number, slug: string) {
  return { id, type, slug, deactivatedAt: null }
}

function makeRel(id: number, sourceOrgId: number, targetOrgId: number, context: number) {
  return { id, sourceOrgId, targetOrgId, context, deactivatedAt: null }
}

describe('VcpOrgRollupService', () => {
  let orgRepo: { findOne: ReturnType<typeof vi.fn>; find: ReturnType<typeof vi.fn> }
  let relRepo: { find: ReturnType<typeof vi.fn> }
  let service: VcpOrgRollupService

  beforeEach(() => {
    orgRepo = {
      findOne: vi.fn(),
      find: vi.fn(),
    }
    relRepo = { find: vi.fn() }
    const dataSource = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'Org') return orgRepo
        if (entity.name === 'OrgRelationship') return relRepo
        throw new Error(`Unexpected entity ${entity.name}`)
      },
    }
    service = new VcpOrgRollupService(dataSource as never)
  })

  it('returns the focus org when it is a practice', async () => {
    orgRepo.findOne.mockResolvedValue(makeOrg(10, AUD_PRACTICE, 'practice-a'))
    const result = await service.resolvePracticeOrgs(10)
    expect(result).toEqual({ orgIds: [10], orgSlugs: ['practice-a'] })
    expect(relRepo.find).not.toHaveBeenCalled()
  })

  it('collects descendant practice orgs from a network', async () => {
    const portfolioContext = [...HIERARCHICAL_CONTEXTS].find((c) => c === 0)!
    orgRepo.findOne.mockResolvedValue(makeOrg(1, NETWORK, 'network-a'))
    relRepo.find.mockResolvedValue([
      makeRel(1, 1, 10, portfolioContext),
      makeRel(2, 1, 11, portfolioContext),
    ])
    orgRepo.find.mockResolvedValue([
      makeOrg(1, NETWORK, 'network-a'),
      makeOrg(10, AUD_PRACTICE, 'practice-a'),
      makeOrg(11, ENT_PRACTICE, 'practice-b'),
    ])

    const result = await service.resolvePracticeOrgs(1)
    expect(result.orgIds).toEqual([10, 11])
    expect(result.orgSlugs).toEqual(['practice-a', 'practice-b'])
  })

  it('does not roll up a practice reached only through a deactivated hub', async () => {
    const portfolioContext = [...HIERARCHICAL_CONTEXTS].find((c) => c === 0)!
    const hub = { ...makeOrg(2, NETWORK, 'hub'), deactivatedAt: new Date() }
    const orgs = [
      makeOrg(1, NETWORK, 'network-a'),
      hub,
      makeOrg(10, AUD_PRACTICE, 'practice-a'),
      makeOrg(11, AUD_PRACTICE, 'practice-direct'),
    ]
    orgRepo.findOne.mockResolvedValue(orgs[0])
    relRepo.find.mockResolvedValue([
      makeRel(1, 1, 2, portfolioContext),
      makeRel(2, 2, 10, portfolioContext),
      makeRel(3, 1, 11, portfolioContext),
    ])
    orgRepo.find.mockImplementation(
      async (opts: {
        where?: { id?: { value?: number[]; _value?: number[] }; deactivatedAt?: unknown }
      }) => {
        if (!isNullOperator(opts.where?.deactivatedAt)) {
          throw new Error('org rollup query must filter deactivatedAt with IsNull()')
        }
        const idOp = opts.where?.id
        const ids = idOp?.value ?? idOp?._value ?? []
        return orgs.filter((o) => ids.includes(o.id) && o.deactivatedAt == null)
      },
    )

    const result = await service.resolvePracticeOrgs(1)
    expect(result.orgIds).toEqual([11])
    expect(result.orgSlugs).toEqual(['practice-direct'])
  })

  it('returns empty rollup when focus org is missing or deactivated', async () => {
    orgRepo.findOne.mockResolvedValue(null)
    const result = await service.resolvePracticeOrgs(99)
    expect(result).toEqual({ orgIds: [], orgSlugs: [] })
  })
})
