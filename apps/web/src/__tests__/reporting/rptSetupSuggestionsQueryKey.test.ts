import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { rptSetupSuggestionsQueryKey } from '@/hooks/useRptProviderHours'
import { resetAllQueries } from '@/lib/resetAppState'

describe('rpt setup suggestions cache', () => {
  it('keeps a separate cache entry per org context and clears it on org switch', async () => {
    const acme = rptSetupSuggestionsQueryKey({}, 'acme')
    const other = rptSetupSuggestionsQueryKey({}, 'other-practice')
    expect(acme).not.toEqual(other)

    const client = new QueryClient()
    client.setQueryData(acme, { locations: [{ locationSlug: 'north' }] })
    expect(client.getQueryData(acme)).toBeDefined()
    await resetAllQueries(client)
    expect(client.getQueryData(acme)).toBeUndefined()
  })
})
