import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { createCdrRouter } from '../../routes/cdr'
import type { SecretsLoader } from '../../services/secrets/SecretsLoader'

describe('createCdrRouter PHI mounts', () => {
  it('mounts an extra guard on patient GET routes vs invoice GET routes', () => {
    const dataSource = {
      getRepository: vi.fn(),
    } as unknown as DataSource
    const router = createCdrRouter({
      dataSource,
      secrets: {} as SecretsLoader,
      secretsManagerClient: {} as SecretsManagerClient,
    })

    type Layer = {
      route?: { path: string; methods: Record<string, boolean>; stack: unknown[] }
    }
    const stack = (router as unknown as { stack: Layer[] }).stack
    const layerCount = (path: string, method: 'get' | 'post') => {
      const layer = stack.find((l) => l.route?.path === path && l.route.methods[method])
      return layer?.route?.stack.length ?? 0
    }

    // read + phi + handler vs read + handler
    expect(layerCount('/patients', 'get')).toBeGreaterThan(layerCount('/invoices', 'get'))
    expect(layerCount('/patients/:slug', 'get')).toBeGreaterThan(
      layerCount('/invoices/:slug', 'get'),
    )
    expect(layerCount('/patients/:slug/sync-clinical-measures', 'post')).toBeGreaterThan(
      layerCount('/payments', 'get'),
    )
    expect(layerCount('/clinical-measures-sync-runs/:runSlug', 'get')).toBeGreaterThan(
      layerCount('/line-items', 'get'),
    )
  })
})
