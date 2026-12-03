import { DEFINITIONS, FOCUS_SETS } from '@quiver/definitions'
import { DEFINITIONS_FEATURE_KEYS, definitionsListResponseSchema } from '@quiver/types'
import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefinitionsRouter } from '../../routes/definitions'
import { testPrincipal } from '../testPrincipal'

const mockResolve = vi.fn()

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

const ITEM_KEYS = [
  'id',
  'kind',
  'version',
  'label',
  'unit',
  'axis',
  'plainLanguage',
  'inputs',
  'fields',
  'bucketDate',
  'completionClock',
  'grain',
  'effectiveDate',
  'reviewStatus',
  'surfaces',
  'helpTitle',
  'helpText',
  'sources',
]

function appWithFeatures(features: string[], audit = vi.fn().mockResolvedValue(undefined)) {
  mockResolve.mockResolvedValue({
    features,
    decisions: Object.fromEntries(features.map((key) => [key, { granted: true, visible: true }])),
  })
  const app = express()
  app.use((req, _res, next) => {
    req.principal = testPrincipal({
      userId: 1,
      orgId: 1,
      orgSlug: 'home',
      isAdmin: false,
      orgType: 2,
    })
    req.audit = { log: audit } as never
    next()
  })
  app.use('/api/definitions', createDefinitionsRouter({} as DataSource))
  return { app, audit }
}

describe('GET /api/definitions', () => {
  beforeEach(() => {
    mockResolve.mockReset()
  })

  it('returns 403 and audits AUTHZ_FORBIDDEN when no feature is granted', async () => {
    const { app, audit } = appWithFeatures([])
    const res = await request(app).get('/api/definitions')
    expect(res.status).toBe(403)
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTHZ_FORBIDDEN' }),
      expect.anything(),
    )
  })

  it.each(DEFINITIONS_FEATURE_KEYS)('returns 200 with only %s', async (feature) => {
    const { app } = appWithFeatures([feature])
    const res = await request(app).get('/api/definitions')
    expect(res.status).toBe(200)
    expect(res.body.definitionVersion).toEqual(expect.any(Number))
    expect(res.body.items).toHaveLength(DEFINITIONS.length)
  })

  it('returns the catalog shape without build metadata', async () => {
    const { app } = appWithFeatures(['vcp.calculator'])
    const res = await request(app).get('/api/definitions')
    const items = res.body.items as Array<Record<string, unknown>>
    for (const item of items) {
      const keys = item.kind === 'kpi' ? [...ITEM_KEYS, 'kpi'] : ITEM_KEYS
      expect(Object.keys(item)).toEqual(keys)
      expect(item).toHaveProperty('helpTitle')
      expect(item).toHaveProperty('helpText')
      if (item.kind === 'kpi') {
        expect(item.kpi).toEqual(
          expect.objectContaining({
            domain: expect.any(String),
            kpiClass: expect.any(String),
            direction: expect.any(String),
            lowerIsBetter: expect.any(Boolean),
            poolingKind: expect.any(String),
            historySource: expect.stringMatching(/^(monthly-snapshot|live-as-of)$/),
          }),
        )
      } else {
        expect(item.kpi).toBeUndefined()
      }
    }
    const closeRate = items.find((item) => item.id === 'vcp.close-rate')
    const activeLine = items.find((item) => item.id === 'rule.active-line')
    expect(closeRate?.surfaces).toEqual(['vcp'])
    expect(activeLine?.surfaces).toEqual(['vcp', 'financial'])
  })

  it('returns focusSets matching FOCUS_SETS (with note and no confidence) alongside definitionVersion and items', async () => {
    const { app } = appWithFeatures(['vcp.calculator'])
    const res = await request(app).get('/api/definitions')
    expect(res.status).toBe(200)
    expect(Object.keys(res.body)).toEqual(['definitionVersion', 'items', 'focusSets'])
    const parsed = definitionsListResponseSchema.parse(res.body)
    expect(parsed.focusSets).toEqual(
      FOCUS_SETS.map((focusSet) => ({
        id: focusSet.id,
        label: focusSet.label,
        side: focusSet.side,
        items: focusSet.items.map((item) => ({
          rank: item.rank,
          label: item.label,
          ids: [...item.ids],
          note: item.note,
        })),
      })),
    )
    for (const focusSet of res.body.focusSets as Array<{ items: Array<Record<string, unknown>> }>) {
      for (const item of focusSet.items) {
        expect(item).toHaveProperty('note')
        expect(item).not.toHaveProperty('confidence')
      }
    }
  })
})
