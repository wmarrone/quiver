import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NOAH_DELETED_LIST_MAX_PAGE_SIZE } from '@quiver/types'
import { createCdrNoahDeletedController } from '../cdrNoahDeletedController'

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: vi.fn(async () => ({ features: [] as string[] })),
  isGrantedInAccess: (access: { features: string[] }, featureKey: string) =>
    access.features.includes(featureKey),
}))

vi.mock('../../services/cdr/noahDeletedRead', () => ({
  listNoahDeletedRows: vi.fn(async () => ({ rows: [], total: 0 })),
}))

import { resolveEffectiveFeatures } from '../../services/featureAccess/resolveEffectiveFeatures'
import { listNoahDeletedRows } from '../../services/cdr/noahDeletedRead'

function apiFile(rel: string): string {
  const fromPackage = path.resolve('src', rel)
  const fromRepo = path.resolve('apps/api/src', rel)
  return existsSync(fromPackage) ? fromPackage : fromRepo
}

function deletedRow(
  kind: 'deleted_patient' | 'deleted_action' | 'merged_alias',
  survivor: string | null,
) {
  return {
    kind,
    patientSlug: 'pat',
    noahOnly: true,
    measureSlug: kind === 'deleted_action' ? 'meas' : '',
    survivorPatientSlug: survivor,
    occurredAt: '2026-10-04T12:00:00.000Z',
    occurredAtSource: 'noah' as const,
    sourceTable: 'cdr_patient',
    sourceId: '1',
  }
}

function response() {
  const state: { status?: number; body?: unknown } = {}
  const res = {
    status(code: number) {
      state.status = code
      return this
    },
    type() {
      return this
    },
    json(body: unknown) {
      state.body = body
      return this
    },
  }
  return { res: res as unknown as Response, state }
}

describe('deleted-in-Noah controller', () => {
  beforeEach(() => {
    vi.mocked(resolveEffectiveFeatures).mockResolvedValue({ features: [] } as never)
    vi.mocked(listNoahDeletedRows).mockClear()
  })

  it('returns 404 when the grant is missing and writes no audit row', async () => {
    const audit = vi.fn()
    const { res, state } = response()
    const controller = createCdrNoahDeletedController({ dataSource: {} } as never)
    await controller.list(
      {
        principal: { effectiveOrgId: 4 },
        query: { page: '1' },
        audit: { log: audit },
      } as unknown as Request,
      res,
    )
    expect(state.status).toBe(404)
    expect(audit).not.toHaveBeenCalled()
    expect(listNoahDeletedRows).not.toHaveBeenCalled()
  })

  it('returns 400 for pageSize 201 and does not write an audit row', async () => {
    vi.mocked(resolveEffectiveFeatures).mockResolvedValue({
      features: ['cdr.noah-deleted.read'],
    } as never)
    const audit = vi.fn()
    const { res, state } = response()
    const controller = createCdrNoahDeletedController({ dataSource: {} } as never)
    await controller.list(
      {
        principal: { effectiveOrgId: 4 },
        query: { page: '1', pageSize: '201' },
        audit: { log: audit },
      } as unknown as Request,
      res,
    )
    expect(state.status).toBe(400)
    expect((state.body as { title?: string }).title).toBe('Invalid page')
    expect(audit).not.toHaveBeenCalled()
    expect(listNoahDeletedRows).not.toHaveBeenCalled()
  })

  it('returns 400 when page times pageSize exceeds 10000', async () => {
    vi.mocked(resolveEffectiveFeatures).mockResolvedValue({
      features: ['cdr.noah-deleted.read'],
    } as never)
    const audit = vi.fn()
    const { res, state } = response()
    const controller = createCdrNoahDeletedController({ dataSource: {} } as never)
    await controller.list(
      {
        principal: { effectiveOrgId: 4 },
        query: { page: '201', pageSize: '50' },
        audit: { log: audit },
      } as unknown as Request,
      res,
    )
    expect(state.status).toBe(400)
    expect(audit).not.toHaveBeenCalled()
    expect(listNoahDeletedRows).not.toHaveBeenCalled()
  })

  it('audits an accepted pageSize and stores a null resource id', async () => {
    vi.mocked(resolveEffectiveFeatures).mockResolvedValue({
      features: ['cdr.noah-deleted.read'],
    } as never)
    const audit = vi.fn()
    const { res, state } = response()
    const controller = createCdrNoahDeletedController({ dataSource: {} } as never)
    await controller.list(
      {
        principal: { effectiveOrgId: 4 },
        query: { page: '2', pageSize: '50' },
        audit: { log: audit },
      } as unknown as Request,
      res,
    )
    expect(state.status).toBeUndefined()
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'noah_es_deleted.read',
        resourceId: null,
        details: { view: 'practice_list', page: 2, pageSize: 50 },
      }),
      expect.anything(),
    )
  })

  it('returns 401 when the request has no principal', async () => {
    const { res, state } = response()
    const controller = createCdrNoahDeletedController({ dataSource: {} } as never)
    await controller.list({ query: {} } as unknown as Request, res)
    expect(state.status).toBe(401)
  })

  it('maps each row kind and skips an alias that has no survivor', async () => {
    vi.mocked(resolveEffectiveFeatures).mockResolvedValue({
      features: ['cdr.noah-deleted.read'],
    } as never)
    vi.mocked(listNoahDeletedRows).mockResolvedValue({
      rows: [
        deletedRow('deleted_patient', null),
        deletedRow('deleted_action', null),
        deletedRow('merged_alias', 'survivor-slug'),
        deletedRow('merged_alias', null),
      ],
      total: 4,
    })
    const { res, state } = response()
    const controller = createCdrNoahDeletedController({ dataSource: {} } as never)
    await controller.list(
      {
        principal: { effectiveOrgId: 4 },
        query: { page: '1', pageSize: '50' },
      } as unknown as Request,
      res,
    )
    const body = state.body as { items: Array<{ kind: string }>; total: number }
    expect(body.items.map((item) => item.kind)).toEqual([
      'deleted_patient',
      'deleted_action',
      'merged_alias',
    ])
    expect(body.total).toBe(4)
  })

  it('audits a chart section and omits the patient row', async () => {
    vi.mocked(resolveEffectiveFeatures).mockResolvedValue({
      features: ['cdr.noah-deleted.read'],
    } as never)
    vi.mocked(listNoahDeletedRows).mockResolvedValue({
      rows: [
        deletedRow('deleted_patient', null),
        deletedRow('deleted_action', null),
        deletedRow('merged_alias', 'survivor'),
        deletedRow('merged_alias', null),
      ],
      total: 3,
    })
    const audit = vi.fn()
    const { res, state } = response()
    const controller = createCdrNoahDeletedController({
      dataSource: {
        getRepository: () => ({ findOne: async () => ({ id: 9, slug: 'pat' }) }),
      },
    } as never)
    await controller.chart(
      {
        principal: { effectiveOrgId: 4 },
        params: { patientSlug: 'pat' },
        audit: { log: audit },
      } as unknown as Request,
      res,
    )
    const body = state.body as { items: Array<{ kind: string }> }
    expect(body.items.map((item) => item.kind)).toEqual(['deleted_action', 'merged_alias'])
    expect(listNoahDeletedRows).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        limit: NOAH_DELETED_LIST_MAX_PAGE_SIZE,
        offset: 0,
        patientSlug: 'pat',
      }),
    )
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'noah_es_deleted.read',
        resourceId: 9,
        details: { view: 'chart_section' },
      }),
      expect.anything(),
    )
  })

  it('returns 404 when the chart patient is not in the org', async () => {
    vi.mocked(resolveEffectiveFeatures).mockResolvedValue({
      features: ['cdr.noah-deleted.read'],
    } as never)
    const { res, state } = response()
    const controller = createCdrNoahDeletedController({
      dataSource: { getRepository: () => ({ findOne: async () => null }) },
    } as never)
    await controller.chart(
      {
        principal: { effectiveOrgId: 4 },
        params: { patientSlug: ['not-a-string'] },
      } as unknown as Request,
      res,
    )
    expect(state.status).toBe(404)
    expect(listNoahDeletedRows).not.toHaveBeenCalled()
  })

  it('returns 401 for a chart request with no principal', async () => {
    const { res, state } = response()
    const controller = createCdrNoahDeletedController({ dataSource: {} } as never)
    await controller.chart({ params: {} } as unknown as Request, res)
    expect(state.status).toBe(401)
  })
})

describe('deleted-in-Noah routes', () => {
  it('mounts GET only, behind PHI', () => {
    const src = readFileSync(apiFile('routes/cdr.ts'), 'utf8')
    expect(src).toContain("r.get('/noah/deleted', phi, noahDeleted.list)")
    expect(src).toContain("r.get('/patients/:patientSlug/noah-deleted', phi, noahDeleted.chart)")
    expect(src).not.toMatch(/r\.(post|put|patch|delete)\([\s\S]*noah\/deleted/)
    expect(src).not.toMatch(/r\.(post|put|patch|delete)\([\s\S]*noah-deleted/)
  })
})
