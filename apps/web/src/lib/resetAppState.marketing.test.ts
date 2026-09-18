import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { resetAllQueries } from './resetAppState'
import { marketingSupportListsQueryKey } from './marketing/queryKeys'

const here = dirname(fileURLToPath(import.meta.url))

describe('marketing query reset (B7)', () => {
  it('clears marketing support-list cache so org switch cannot show prior-org PHI', async () => {
    const qc = new QueryClient()
    const key = marketingSupportListsQueryKey({ orgSlug: 'org-a', xOrgContext: null })
    qc.setQueryData(key, { items: [{ slug: 'stale', name: 'Prior org list' }] })
    await resetAllQueries(qc)
    expect(qc.getQueryData(key)).toBeUndefined()
  })

  it('org switch and logout call resetAllQueries', () => {
    const switchSrc = readFileSync(join(here, '../hooks/useMyOrgs.ts'), 'utf8')
    const logoutSrc = readFileSync(join(here, '../shells/ShellSelector.tsx'), 'utf8')
    expect(switchSrc).toContain('await resetAllQueries(qc)')
    expect(logoutSrc).toContain('await resetAllQueries(qc)')
  })
})

describe('marketing UI holds slice 4 (B5)', () => {
  it('does not import webhook send or destination UI', () => {
    const editor = readFileSync(join(here, '../routes/marketing/lists/editor.tsx'), 'utf8')
    const index = readFileSync(join(here, '../routes/marketing/lists/index.tsx'), 'utf8')
    const hooks = readFileSync(join(here, '../hooks/useMarketingSupportLists.ts'), 'utf8')
    const blob = `${editor}\n${index}\n${hooks}`
    expect(blob).not.toMatch(/webhook\/send|destination|template hydrate|hmac/i)
    expect(blob).not.toContain('sendWebhook')
  })
})
