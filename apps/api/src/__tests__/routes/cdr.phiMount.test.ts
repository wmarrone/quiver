import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { createCdrRouter } from '../../routes/cdr'

describe('createCdrRouter PHI mounts', () => {
  it('mounts an extra guard on patient GET routes vs invoice GET routes', () => {
    const dataSource = {
      getRepository: vi.fn(),
    } as unknown as DataSource
    const router = createCdrRouter({
      dataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    type Layer = {
      route?: { path: string; methods: Record<string, boolean>; stack: unknown[] }
    }
    const stack = (router as unknown as { stack: Layer[] }).stack
    const layerCount = (path: string, method: 'get' | 'post' | 'patch') => {
      const layer = stack.find((l) => l.route?.path === path && l.route.methods[method])
      return layer?.route?.stack.length ?? 0
    }

    // read + phi + handler vs read + handler
    expect(layerCount('/patients', 'get')).toBeGreaterThan(layerCount('/invoices', 'get'))
    expect(layerCount('/patients/:slug', 'get')).toBeGreaterThan(
      layerCount('/invoices/:slug', 'get'),
    )
    expect(layerCount('/patients/:patientSlug/visits/:visitSlug/workspace', 'get')).toBeGreaterThan(
      layerCount('/invoices', 'get'),
    )
    expect(
      layerCount('/patients/:patientSlug/visits/:visitSlug/workspace', 'patch'),
    ).toBeGreaterThan(layerCount('/invoices', 'get'))
    expect(
      layerCount('/patients/:patientSlug/visits/:visitSlug/unaided-results', 'get'),
    ).toBeGreaterThan(layerCount('/invoices', 'get'))
    expect(layerCount('/patients/:slug/sync-clinical-measures', 'post')).toBeGreaterThan(
      layerCount('/payments', 'get'),
    )
    expect(layerCount('/clinical-measures-sync-runs/:runSlug', 'get')).toBeGreaterThan(
      layerCount('/line-items', 'get'),
    )
  })
})
