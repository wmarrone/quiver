import { describe, expect, it } from 'vitest'
import {
  financialLedgerQueryKey,
  financialMonthToDateQueryKey,
  financialWorklistQueryKey,
} from './queryKeys'

describe('financial query keys', () => {
  it('include org slug and xOrgContext so caches cannot leak across orgs', () => {
    const a = financialMonthToDateQueryKey({
      view: 'practice',
      orgSlug: 'org-a',
      xOrgContext: null,
    })
    const b = financialMonthToDateQueryKey({
      view: 'practice',
      orgSlug: 'org-b',
      xOrgContext: null,
    })
    expect(a).not.toEqual(b)
    expect(a).toContain('org-a')
    const worklist = financialWorklistQueryKey({
      view: 'practice',
      orgSlug: 'org-a',
      xOrgContext: 'practice-x',
      kind: 'undelivered-devices',
      page: 1,
      pageSize: 25,
    })
    expect(worklist).toContain('org-a')
    expect(worklist).toContain('practice-x')
    const ledger = financialLedgerQueryKey({
      view: 'practice',
      orgSlug: 'org-a',
      xOrgContext: 'practice-x',
      kind: 'invoiced',
      page: 1,
      pageSize: 25,
    })
    expect(ledger).toContain('org-a')
    expect(ledger).toContain('practice-x')
    expect(ledger).toContain('invoiced')
  })
})
