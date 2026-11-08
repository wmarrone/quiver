import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { resetAllQueries } from '@/lib/resetAppState'

const here = dirname(fileURLToPath(import.meta.url))

describe('KPI history query cache', () => {
  it('clears history when the org changes and when the session ends', async () => {
    const qc = new QueryClient()
    const historyKey = ['kpi-history', 'org-a', 'practice:north', 13, false, false, null]
    const scopeKey = ['kpi-history-scopes', 'org-a']
    qc.setQueryData(historyKey, { months: ['2026-10'] })
    qc.setQueryData(scopeKey, { scopes: [{ slug: 'north' }] })
    await resetAllQueries(qc)
    expect(qc.getQueryData(historyKey)).toBeUndefined()
    expect(qc.getQueryData(scopeKey)).toBeUndefined()

    const hook = readFileSync(join(here, 'useKpiHistory.ts'), 'utf8')
    expect(hook).toContain("queryKey: ['kpi-history-scopes', orgKey]")
    expect(hook).toContain("'kpi-history'")
    expect(hook).toContain('orgKey')
    const switchSrc = readFileSync(join(here, '../../hooks/useMyOrgs.ts'), 'utf8')
    const logoutSrc = readFileSync(join(here, '../../shells/ShellSelector.tsx'), 'utf8')
    expect(switchSrc).toContain('await resetAllQueries(qc)')
    expect(logoutSrc).toContain('await resetAllQueries(qc)')
  })
})
