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
    const principal = readFileSync(join(__dirname, '../../middleware/guestPrincipal.ts'), 'utf8')
    expect(app).not.toContain("app.use('/marketing-downloads'")
    expect(app).not.toContain("'/api/marketing-downloads'")
    expect(guest).toContain("r.post('/marketing/start'")
    expect(guest).toContain("'/marketing/start', withMinDuration(), guestClaimRateLimitByIp")
    expect(guest).toContain("r.post('/marketing/verify/email/start', guestVerifyRateLimitByIp")
    expect(guest).toContain("r.post('/marketing/verify', guestVerifyRateLimitByIp")
    expect(principal).toContain("guestPurpose === 'marketing_support_list'")
  })

  it('sets Cache-Control: no-store on CSV download', () => {
    expect(controller).toContain("res.setHeader('Cache-Control', 'no-store')")
  })
})
