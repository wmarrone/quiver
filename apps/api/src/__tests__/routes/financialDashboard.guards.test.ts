import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { createFinancialDashboardRouter } from '../../routes/financialDashboard'

describe('createFinancialDashboardRouter guards', () => {
  it('mounts PHI on practice patient routes only, and keeps practice vs portfolio as separate paths', () => {
    const dataSource = { getRepository: vi.fn() } as unknown as DataSource
    const router = createFinancialDashboardRouter(dataSource, {
      getEffective: vi.fn(),
    } as never)

    type Layer = {
      route?: { path: string; methods: Record<string, boolean>; stack: unknown[] }
    }
    const stack = (router as unknown as { stack: Layer[] }).stack
    const layerCount = (path: string) => {
      const layer = stack.find((l) => l.route?.path === path && l.route.methods.get)
      return layer?.route?.stack.length ?? 0
    }

    expect(layerCount('/practice/month-to-date')).toBeGreaterThan(0)
    expect(layerCount('/portfolio/month-to-date')).toBeGreaterThan(0)
    expect(layerCount('/practice/worklist')).toBeGreaterThan(layerCount('/practice/month-to-date'))
    expect(layerCount('/portfolio/worklist')).toBe(layerCount('/portfolio/forecast'))
    expect(layerCount('/practice/worklist')).toBeGreaterThan(layerCount('/portfolio/worklist'))
    expect(layerCount('/practice/ledger')).toBe(layerCount('/practice/worklist'))
    expect(layerCount('/practice/opportunity-visits')).toBe(layerCount('/practice/worklist'))
    expect(layerCount('/portfolio/ledger')).toBe(layerCount('/portfolio/worklist'))
    expect(layerCount('/portfolio/opportunity-visits')).toBe(layerCount('/portfolio/forecast'))
  })
})
