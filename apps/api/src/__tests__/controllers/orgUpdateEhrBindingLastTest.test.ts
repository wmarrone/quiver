import type { NextFunction, Request, Response } from 'express'
import type { DataSource, EntityManager } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { createOrgController } from '../../controllers/orgController'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import { testPrincipal } from '../testPrincipal'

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

function makeReq(body: unknown): Request {
  return {
    params: { slug: 'acme' },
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

function buildDs(org: Org, ehrUpdate: ReturnType<typeof vi.fn>) {
  return {
    getRepository: (entity: unknown) => {
      if (entity === Org) {
        return { findOne: vi.fn().mockResolvedValue(org) }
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
  } as unknown as DataSource
}

describe('orgController.update EHR binding last-test', () => {
  it('clears last-test when a human PATCH changes ehrPracticeId and does not write a new id from test', async () => {
    const org = practiceOrg()
    const ehrUpdate = vi.fn(async () => ({ affected: 1 }))
    const res = makeRes()
    await createOrgController(buildDs(org, ehrUpdate)).update(
      makeReq({ ehrPracticeId: '1333' }),
      res,
      next,
    )
    expect(org.ehrPracticeId).toBe('1333')
    expect(ehrUpdate).toHaveBeenCalledWith(
      { orgId: 2 },
      { lastTestAt: null, lastTestStatus: null, lastTestError: null },
    )
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ehrPracticeId: '1333' }))
  })

  it('clears last-test when a human PATCH changes ehrSystem', async () => {
    const org = practiceOrg({ ehrSystem: 1, ehrPracticeId: '1333' })
    const ehrUpdate = vi.fn(async () => ({ affected: 1 }))
    await createOrgController(buildDs(org, ehrUpdate)).update(
      makeReq({ ehrSystem: 2 }),
      makeRes(),
      next,
    )
    expect(org.ehrSystem).toBe(2)
    expect(ehrUpdate).toHaveBeenCalledWith(
      { orgId: 2 },
      { lastTestAt: null, lastTestStatus: null, lastTestError: null },
    )
  })

  it('does not clear last-test when the EHR binding is unchanged', async () => {
    const org = practiceOrg()
    const ehrUpdate = vi.fn(async () => ({ affected: 1 }))
    await createOrgController(buildDs(org, ehrUpdate)).update(
      makeReq({ name: 'Acme Audiology Renamed' }),
      makeRes(),
      next,
    )
    expect(ehrUpdate).not.toHaveBeenCalled()
  })
})
