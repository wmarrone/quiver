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

  it('redeems a download from a POST body, never a path or query token', () => {
    const downloads = readFileSync(join(__dirname, '../marketingDownloads.ts'), 'utf8')
    const app = readFileSync(join(__dirname, '../../app.ts'), 'utf8')
    expect(downloads).toContain("r.post('/redeem'")
    expect(downloads).toContain('token: z.string()')
    expect(downloads).not.toMatch(/req\.(params|query)/)
    expect(app).toContain("app.use('/marketing-downloads'")
    expect(app).not.toContain("'/api/marketing-downloads'")
  })

  it('sets Cache-Control: no-store on CSV download', () => {
    expect(controller).toContain("res.setHeader('Cache-Control', 'no-store')")
  })
})
