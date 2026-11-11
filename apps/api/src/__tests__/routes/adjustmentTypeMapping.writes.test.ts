import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCdrRouter } from '../../routes/cdr'
import { testPrincipal } from '../testPrincipal'

const mocks = vi.hoisted(() => ({
  upsert: vi.fn(),
  listForOrg: vi.fn(),
  bumpRevision: vi.fn(),
  enqueue: vi.fn(),
  insertAudit: vi.fn(),
  reconcileOrg: vi.fn(),
}))

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: vi.fn().mockResolvedValue({
    features: ['org-admin.users.manage'],
    decisions: { 'org-admin.users.manage': { granted: true, visible: true } },
  }),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

vi.mock('../../services/cdr/cdrAdjustmentTypeMappingService', () => ({
  createCdrAdjustmentTypeMappingService: () => ({
    upsert: mocks.upsert,
    remove: vi.fn(),
    findForOrg: vi.fn().mockResolvedValue({ id: '1', slug: 'map' }),
    listForOrg: mocks.listForOrg,
  }),
}))

vi.mock('../../services/audit/AuditLogWriter', () => ({
  buildAuditLogRowFromHttpRequest: () => ({
    details: {
      adjustmentType: 'Staff discount',
      oldRole: null,
      newRole: 'write_off',
      requestId: 'req',
    },
  }),
  insertAuditLogRowTx: mocks.insertAudit,
}))

vi.mock('../../services/vcp/concessionMappingRevision', () => ({
  bumpRevision: mocks.bumpRevision,
  reconcileOrg: mocks.reconcileOrg,
}))

vi.mock('../../services/workQueue/scheduledWorkQueue', () => ({
  enqueueVcpPrecompute: mocks.enqueue,
}))

const transaction = vi.fn(async (fn: (em: object) => Promise<unknown>) => fn({}))

function appFor(partial: Parameters<typeof testPrincipal>[0]) {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.principal = testPrincipal(partial)
    req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
    next()
  })
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource: {
        transaction,
        getRepository: () => ({ findOne: vi.fn(), find: vi.fn() }),
      } as unknown as DataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    }),
  )
  return app
}

const admin = { userId: 7, orgId: 4, effectiveOrgId: 4, homeUserId: 7, canAccessPhi: true }

describe('adjustment type mapping writes', () => {
  beforeEach(() => {
    transaction.mockClear()
    mocks.upsert.mockReset()
    mocks.listForOrg.mockReset()
    mocks.bumpRevision.mockReset()
    mocks.enqueue.mockReset()
    mocks.insertAudit.mockReset()
    mocks.reconcileOrg.mockReset()
    mocks.listForOrg.mockResolvedValue({ rows: [], currentRevision: 1, recomputedRevision: 0 })
    mocks.enqueue.mockResolvedValue({ slug: 'job', attempt: 0 })
    mocks.upsert.mockResolvedValue({
      id: 9,
      adjustmentType: 'Staff discount',
      oldRole: null,
      newRole: 'write_off',
      created: true,
    })
  })

  it('refuses an investor write and a unit-scoped write before any mapping change', async () => {
    const investor = await request(
      appFor({ ...admin, homeOrgType: ORG_TYPE_BY_KEY.get('investor')!.code }),
    )
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: 'Staff discount', role: 'write_off' })
    expect(investor.status).toBe(403)
    const units = await request(
      appFor({
        ...admin,
        nonclinicalScope: {
          kind: 'units',
          operatingUnitIds: [1],
          operatingUnitSlugs: [],
          locationIds: [1],
        },
      }),
    ).delete('/api/cdr/adjustment-type-mappings/map')
    expect(units.status).toBe(403)
    expect(transaction).not.toHaveBeenCalled()
    expect(mocks.upsert).not.toHaveBeenCalled()
    expect(mocks.bumpRevision).not.toHaveBeenCalled()
  })

  it('rolls back the edit when the audit insert fails', async () => {
    mocks.insertAudit.mockRejectedValue(new Error('audit down'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await request(appFor(admin))
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: 'Staff discount', role: 'write_off' })
    expect(res.status).toBe(500)
    expect(mocks.bumpRevision).not.toHaveBeenCalled()
    expect(mocks.enqueue).not.toHaveBeenCalled()
    expect(JSON.stringify(res.body)).not.toContain('Staff discount')
    error.mockRestore()
  })

  it('returns 200 when a step after the commit fails', async () => {
    mocks.insertAudit.mockResolvedValue(undefined)
    mocks.reconcileOrg.mockRejectedValue(new Error('queue down'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await request(appFor(admin))
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: 'Staff discount', role: 'write_off' })
    expect(res.status).toBe(200)
    expect(mocks.bumpRevision).toHaveBeenCalledOnce()
    expect(mocks.enqueue).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        requestedByUserId: 7,
        actingAsUserId: null,
        origin: 'concession-mapping',
      }),
    )
    error.mockRestore()
  })

  it('returns the list response with a flag when the list read after save fails', async () => {
    mocks.listForOrg.mockRejectedValue(new Error('list down'))
    const res = await request(appFor(admin))
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: 'Staff discount', role: 'write_off' })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      rows: [],
      mappedCount: 0,
      totalCount: 0,
      unmappedCount: 0,
      unmappedAmountCents: 0,
      noTypeCount: 0,
      noTypeAmountCents: 0,
      otherTypeCount: 0,
      currentRevision: 0,
      recomputedRevision: 0,
      listUnavailable: true,
    })
  })

  it('returns 200 without an audit or a revision bump when the role is unchanged', async () => {
    mocks.upsert.mockResolvedValue('unchanged')
    const res = await request(appFor(admin))
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: 'Staff discount', role: 'write_off' })
    expect(res.status).toBe(200)
    expect(mocks.insertAudit).not.toHaveBeenCalled()
    expect(mocks.bumpRevision).not.toHaveBeenCalled()
    expect(mocks.enqueue).not.toHaveBeenCalled()
  })
})
