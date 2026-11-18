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
    const teardownSrc = readFileSync(join(here, 'abandonActiveOrg.ts'), 'utf8')
    const logoutSrc = readFileSync(join(here, '../shells/ShellSelector.tsx'), 'utf8')
    expect(switchSrc).toContain('abandonActiveOrg')
    expect(teardownSrc).toContain('await resetAllQueries(qc)')
    expect(logoutSrc).toContain('await resetAllQueries(qc)')
  })
})

describe('marketing handoff UI', () => {
  it('sends webhooks from the staff client and does not offer a magic CSV link', () => {
    const editor = readFileSync(join(here, '../routes/marketing/lists/editor.tsx'), 'utf8')
    const app = readFileSync(join(here, '../App.tsx'), 'utf8')
    expect(editor).toContain('sendWebhook')
    expect(editor).toContain('Send invites')
    expect(editor).not.toMatch(/hmac/i)
    expect(editor).not.toContain('Copy CSV link')
    expect(app).not.toContain('path="/marketing/download"')
  })
})
