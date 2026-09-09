import type { NextFunction, Request, Response } from 'express'
import type { DataSource, EntityManager } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { createOrgController } from '../../controllers/orgController'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import { testPrincipal } from '../testPrincipal'
import {
  EHR_PRACTICE_CLAIM_DETAIL,
  EHR_PRACTICE_CLAIM_TITLE,
  findConflictingEhrPracticeClaim,
} from '../../services/orgs/ehrPracticeClaim'

const audPracticeType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const next = vi.fn() as NextFunction

function makeRes(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
    type: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    end: vi.fn().mockReturnThis(),
  } as unknown as Response
}

function practiceOrg(overrides: Partial<Org> = {}): Org {
  return Object.assign(new Org(), {
    id: 2,
    slug: 'acme',
    name: 'Acme Audiology',
    type: audPracticeType,
    isHipaaCe: true,
    ehrSystem: 1,
    ehrPracticeId: '9999',
    isPracticeGroup: false,
    deactivatedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  })
}

function makeReq(body: unknown, slug = 'acme'): Request {
  return {
    params: { slug },
    body,
    audit: { log: vi.fn().mockResolvedValue(undefined) },
    principal: testPrincipal({
      userId: 1,
      orgId: 1,
      isAdmin: true,
      orgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
    }),
  } as unknown as Request
}

function buildDs(opts: { target: Org; claimedBy?: Org | null }) {
  const ehrUpdate = vi.fn(async () => ({ affected: 1 }))
  const findOne = vi.fn(async (q: { where?: Partial<Org> }) => {
    const where = q.where ?? {}
    if (where.slug != null) {
      return where.slug === opts.target.slug ? opts.target : null
    }
    if (where.ehrSystem != null && where.ehrPracticeId != null) {
      if (
        opts.claimedBy != null &&
        opts.claimedBy.ehrSystem === where.ehrSystem &&
        opts.claimedBy.ehrPracticeId === where.ehrPracticeId
      ) {
        return opts.claimedBy
      }
      if (
        opts.target.ehrSystem === where.ehrSystem &&
        opts.target.ehrPracticeId === where.ehrPracticeId
      ) {
        return opts.target
      }
      return null
    }
    return opts.target
  })
  return {
    ehrUpdate,
    ds: {
      getRepository: (entity: unknown) => {
        if (entity === Org) {
          return { findOne, create: (row: Partial<Org>) => Object.assign(new Org(), row) }
        }
        throw new Error(`unexpected ${String(entity)}`)
      },
      transaction: async (fn: (manager: EntityManager) => Promise<void>) => {
        const manager = {
          getRepository: (entity: unknown) => {
            if (entity === Org) {
              return { save: vi.fn(async (row: Org) => row) }
            }
            if (entity === OrgEhrConnection) {
              return { update: ehrUpdate }
            }
            throw new Error(`unexpected manager ${String(entity)}`)
          },
        } as unknown as EntityManager
        await fn(manager)
      },
    } as unknown as DataSource,
  }
}

describe('findConflictingEhrPracticeClaim', () => {
  it('allows multiple unbound (null) stubs', async () => {
    const repo = {
      findOne: vi.fn().mockResolvedValue(null),
    }
    expect(await findConflictingEhrPracticeClaim(repo, null, null)).toBeNull()
    expect(await findConflictingEhrPracticeClaim(repo, 1, null)).toBeNull()
    expect(repo.findOne).not.toHaveBeenCalled()
  })

  it('ignores the same org holding the pair', async () => {
    const self = practiceOrg({ ehrPracticeId: '1663' })
    const repo = { findOne: vi.fn().mockResolvedValue(self) }
    expect(await findConflictingEhrPracticeClaim(repo, 1, '1663', self.id)).toBeNull()
  })
})

describe('orgController EHR practice claim', () => {
  it('rejects a second org claiming a bound pair', async () => {
    const target = practiceOrg({ id: 3, slug: 'beta', ehrSystem: 1, ehrPracticeId: '4204' })
    const claimedBy = practiceOrg({ id: 2, slug: 'acme', ehrSystem: 1, ehrPracticeId: '1663' })
    const { ds } = buildDs({ target, claimedBy })
    const res = makeRes()
    await createOrgController(ds).update(
      makeReq({ ehrSystem: 1, ehrPracticeId: '1663' }, 'beta'),
      res,
      next,
    )
    expect(res.status).toHaveBeenCalledWith(409)
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        title: EHR_PRACTICE_CLAIM_TITLE,
        detail: EHR_PRACTICE_CLAIM_DETAIL,
      }),
    )
  })

  it('allows the incumbent to keep its own pair', async () => {
    const target = practiceOrg({ ehrSystem: 1, ehrPracticeId: '1663' })
    const { ds, ehrUpdate } = buildDs({ target, claimedBy: target })
    const res = makeRes()
    await createOrgController(ds).update(
      makeReq({ ehrSystem: 1, ehrPracticeId: '1663' }),
      res,
      next,
    )
    expect(ehrUpdate).not.toHaveBeenCalled()
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ehrPracticeId: '1663' }))
  })
})
