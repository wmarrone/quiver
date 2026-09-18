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

  it('does not mount webhook send or destination routes while slice 4 is held', () => {
    expect(src).not.toMatch(/webhook|destination/i)
    expect(controller).not.toMatch(/webhook\/send|support-list-destinations/)
  })

  it('sets Cache-Control: no-store on CSV download', () => {
    expect(controller).toContain("res.setHeader('Cache-Control', 'no-store')")
  })
})
