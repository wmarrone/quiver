import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = readFileSync(join(__dirname, '../marketing.ts'), 'utf8')
const controller = readFileSync(
  join(__dirname, '../../controllers/marketingSupportListController.ts'),
  'utf8',
)

describe('marketing support list route guards', () => {
  it('requires feature + PHI on the router (every path)', () => {
    expect(src).toContain("requireFeature(dataSource, 'marketing.support_lists')")
    expect(src).toContain('requirePhiAccess()')
    expect(src).toMatch(/r\.use\(feature,\s*phi\)/)
  })

  it('mounts webhook send on the staff router and not a public redeem', () => {
    expect(src).toContain("'/support-lists/:slug/webhook/send'")
    expect(src).not.toContain('/marketing-downloads')
  })

  it('does not mount a public magic-link redeem', () => {
    const app = readFileSync(join(__dirname, '../../app.ts'), 'utf8')
    const guest = readFileSync(join(__dirname, '../guest.ts'), 'utf8')
    const handlers = readFileSync(join(__dirname, '../marketingGuestHandlers.ts'), 'utf8')
    const principal = readFileSync(join(__dirname, '../../middleware/guestPrincipal.ts'), 'utf8')
    expect(app).not.toContain("app.use('/marketing-downloads'")
    expect(app).not.toContain("'/api/marketing-downloads'")
    expect(guest).toContain("r.post('/marketing/start'")
    expect(guest).toContain("'/marketing/start', withMinDuration(), guestClaimRateLimitByIp")
    expect(guest).toContain("r.post('/marketing/verify/email/start', guestVerifyRateLimitByIp")
    expect(guest).toContain("r.post('/marketing/verify', guestVerifyRateLimitByIp")
    expect(guest).toContain("r.get('/marketing/csv'")
    expect(guest).toContain(
      'const guestMarketingReadRateLimitByIp = createGuestMarketingReadRateLimitByIp(dataSource)',
    )
    expect(guest).toContain(
      "r.get('/marketing/runs', guestMarketingReadRateLimitByIp, marketingGuest.readRuns)",
    )
    expect(guest).toContain(
      "r.get('/marketing/csv', guestMarketingReadRateLimitByIp, marketingGuest.downloadCsv)",
    )
    expect(guest.match(/createGuestMarketingReadRateLimitByIp\(/g)).toHaveLength(1)
    expect(guest).toContain("r.post('/marketing/verify', guestVerifyRateLimitByIp")
    expect(guest).not.toContain("r.get('/marketing/runs', guestVerifyRateLimitByIp")
    expect(guest).not.toContain("r.get('/marketing/csv', guestVerifyRateLimitByIp")
    expect(guest).not.toContain('marketingGuestFromSession')
    expect(guest).not.toContain('X-Org-Context')
    expect(handlers).toContain('marketingGuestFromSession')
    expect(handlers).toContain(
      "sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')",
    )
    expect(handlers).not.toContain('X-Org-Context')
    expect(principal).toContain("guestPurpose === 'marketing_support_list'")
  })

  it('sets Cache-Control: no-store on CSV download', () => {
    expect(controller).toContain("res.setHeader('Cache-Control', 'no-store')")
  })
})
