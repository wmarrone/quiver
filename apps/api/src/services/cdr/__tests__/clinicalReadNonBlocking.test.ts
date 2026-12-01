/**
 * QVR-247-AC12: Clinical reads serve directly from the Quiver DB and NEVER call Suno
 * synchronously or block behind visit-window refresh skips / 429s.
 */
import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CdrVisit } from '../../../entities/CdrVisit'
import { createCdrRouter } from '../../../routes/cdr'
import { testPrincipal } from '../../../__tests__/testPrincipal'

const mockResolve = vi.fn()

vi.mock('../../featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

function buildClinicalApp(opts: { canAccessPhi: boolean }) {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    throw new Error('Clinical read must never issue outbound HTTP calls to Suno')
  })

  const visitQb = {
    leftJoin: vi.fn().mockReturnThis(),
    leftJoinAndSelect: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    innerJoinAndSelect: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    offset: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    clone: vi.fn(),
    getMany: vi.fn().mockResolvedValue([]),
    getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
    getRawMany: vi.fn().mockResolvedValue([]),
    getRawAndEntities: vi.fn().mockResolvedValue({ entities: [], raw: [] }),
    getCount: vi.fn().mockResolvedValue(0),
  }
  visitQb.clone.mockReturnValue(visitQb)

  const dataSource = {
    getRepository: (entity: unknown) => {
      if (entity === CdrVisit) {
        return { createQueryBuilder: () => visitQb }
      }
      return {
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue(null),
        createQueryBuilder: () => visitQb,
      }
    },
  } as unknown as DataSource

  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.principal = testPrincipal({
      userId: 10,
      orgId: 2,
      effectiveOrgId: 2,
      orgType: 2,
      homeOrgId: 2,
      homeOrgType: 2,
      isAdmin: true,
      homeIsAdmin: true,
      canAccessPhi: opts.canAccessPhi,
    })
    req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
    next()
  })
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    }),
  )
  return { app, fetchSpy }
}

describe('Clinical read non-blocking guarantee (QVR-247-AC12)', () => {
  beforeEach(() => {
    mockResolve.mockResolvedValue({
      features: ['cdr.clinical-review.read'],
      decisions: { 'cdr.clinical-review.read': { granted: true, visible: true } },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('serves GET /api/cdr/visits directly from Quiver DB with 200 OK and zero Suno HTTP calls', async () => {
    const { app, fetchSpy } = buildClinicalApp({ canAccessPhi: true })
    const res = await request(app).get('/api/cdr/visits').timeout(3000)
    expect(res.status).toBe(200)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('denies GET /api/cdr/visits with 403 when canAccessPhi is false', async () => {
    const { app, fetchSpy } = buildClinicalApp({ canAccessPhi: false })
    const res = await request(app).get('/api/cdr/visits').timeout(3000)
    expect(res.status).toBe(403)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
