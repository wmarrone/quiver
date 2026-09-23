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

describe('marketing handoff UI', () => {
  it('sends webhooks from the staff client and keeps the download page outside the login shell', () => {
    const editor = readFileSync(join(here, '../routes/marketing/lists/editor.tsx'), 'utf8')
    const app = readFileSync(join(here, '../App.tsx'), 'utf8')
    expect(editor).toContain('sendWebhook')
    expect(editor).not.toMatch(/hmac/i)
    const downloadAt = app.indexOf('path="/marketing/download"')
    const protectedAt = app.indexOf('<Route element={<ProtectedRoute />}>')
    expect(downloadAt).toBeGreaterThan(-1)
    expect(downloadAt).toBeLessThan(protectedAt)
    const page = readFileSync(join(here, '../routes/marketing/download.tsx'), 'utf8')
    expect(page).toContain('JSON.stringify({ token })')
    expect(page).toContain('/marketing-downloads/redeem')
    expect(page).not.toContain('/redeem/')
  })
})
