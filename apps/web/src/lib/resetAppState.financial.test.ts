import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { resetAllQueries } from './resetAppState'
import { financialMonthToDateQueryKey, financialWorklistQueryKey } from './financial/queryKeys'

const here = dirname(fileURLToPath(import.meta.url))

describe('financial query reset', () => {
  it('clears financial dashboard cache so org switch cannot show prior-org dollars', async () => {
    const qc = new QueryClient()
    const monthKey = financialMonthToDateQueryKey({
      view: 'practice',
      orgSlug: 'org-a',
      xOrgContext: null,
    })
    const worklistKey = financialWorklistQueryKey({
      view: 'practice',
      orgSlug: 'org-a',
      xOrgContext: null,
      kind: 'undelivered-devices',
      page: 1,
      pageSize: 25,
    })
    qc.setQueryData(monthKey, { totals: { invoicedCents: '1' } })
    qc.setQueryData(worklistKey, { items: [{ patientDisplayName: 'stale' }] })
    await resetAllQueries(qc)
    expect(qc.getQueryData(monthKey)).toBeUndefined()
    expect(qc.getQueryData(worklistKey)).toBeUndefined()
  })

  it('org switch and logout call resetAllQueries', () => {
    const switchSrc = readFileSync(join(here, '../hooks/useMyOrgs.ts'), 'utf8')
    const logoutSrc = readFileSync(join(here, '../shells/ShellSelector.tsx'), 'utf8')
    expect(switchSrc).toContain('await resetAllQueries(qc)')
    expect(logoutSrc).toContain('await resetAllQueries(qc)')
  })
})
