/**
 * Staff router HTTP without a DB: unauth, bad body, missing slug.
 * Flag-off 404 is in featureGuards.test.ts and the integration suite.
 */
import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { createAcquisitionDealsRouter } from '../../routes/acquisitionDeals'
import { testPrincipal } from '../testPrincipal'

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: async () => ({
    features: ['acquisition.crm'],
    decisions: {
      'acquisition.crm': { granted: true, visible: true, reason: 'granted' },
    },
  }),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

const networkType = ORG_TYPE_BY_KEY.get('network')!.code

function thinDataSource(): DataSource {
  return {
    getRepository: (entity: { name?: string }) => {
      const name = typeof entity === 'function' ? entity.name : entity?.name
      if (name === 'Org') {
        return {
          findOne: async () => ({
            id: 7,
            type: networkType,
            isPracticeGroup: false,
            deactivatedAt: null,
          }),
        }
      }
      return {
        findOne: async () => null,
        find: async () => [],
        save: async (x: unknown) => x,
      }
    },
  } as unknown as DataSource
}

function appWith(principal?: ReturnType<typeof testPrincipal>) {
  const app = express()
  app.use(express.json())
  if (principal != null) {
    app.use((req, _res, next) => {
      ;(req as express.Request & { principal?: typeof principal }).principal = principal
      next()
    })
  }
  app.use('/api/acquisition-deals', createAcquisitionDealsRouter(thinDataSource()))
  return app
}

const staff = testPrincipal({
  userId: 3,
  orgId: 7,
  orgSlug: 'net',
  isAdmin: true,
  orgType: networkType,
  effectiveOrgId: 7,
  effectiveOrgSlug: 'net',
  effectiveOrgType: networkType,
})

describe('acquisition-deals staff router', () => {
  it('GET /board without a principal is 401', async () => {
    const res = await request(appWith()).get('/api/acquisition-deals/board')
    expect(res.status).toBe(401)
    expect(res.body.type).toBe('/problems/auth-required')
  })

  it('POST / with an empty body is 400', async () => {
    const res = await request(appWith(staff)).post('/api/acquisition-deals').send({})
    expect(res.status).toBe(400)
    expect(res.body.type).toBe('/problems/bad-request')
    expect(res.status).not.toBe(401)
  })

  it('GET /:slug for a missing deal is 404', async () => {
    const res = await request(appWith(staff)).get('/api/acquisition-deals/zzzznotadeal0000000001')
    expect(res.status).toBe(404)
    expect(res.body.type).toBe('/problems/not-found')
  })
})
