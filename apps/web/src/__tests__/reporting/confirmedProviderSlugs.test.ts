import { describe, expect, it } from 'vitest'
import { confirmedProviderSlugs } from '@/components/reporting/ReportingHoursSetupWizard'

describe('confirmedProviderSlugs', () => {
  const candidates = [
    { slug: 'already', isProvider: true },
    { slug: 'kept', isProvider: false },
    { slug: 'unchecked', isProvider: false },
  ]

  it('keeps already-marked providers and people still checked on the Providers step', () => {
    const kept = confirmedProviderSlugs(candidates, new Set(['kept']))
    expect([...kept].sort()).toEqual(['already', 'kept'])
  })

  it('drops a candidate the operator unchecked, even if they were default-checked', () => {
    const kept = confirmedProviderSlugs(candidates, new Set())
    expect(kept.has('unchecked')).toBe(false)
    expect(kept.has('kept')).toBe(false)
    expect(kept.has('already')).toBe(true)
  })
})
