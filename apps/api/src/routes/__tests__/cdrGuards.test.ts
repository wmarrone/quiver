import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = readFileSync(join(__dirname, '../cdr.ts'), 'utf8')

describe('CDR list route guards', () => {
  it('PHI patient lists require the feature gate and requirePhiAccess', () => {
    expect(src).toMatch(/r\.get\('\/noah\/patients',\s*noahRead,\s*phi,\s*noah\.list\)/)
    expect(src).toMatch(/r\.get\('\/noah\/patients\/:slug',\s*noahRead,\s*phi,\s*noah\.detail\)/)
    expect(src).toContain("requireFeature(d.dataSource, 'cdr.clinical-review.read')")
    expect(src).toMatch(/r\.get\('\/patients',\s*read,\s*phi,\s*c\.list\)/)
    expect(src).toMatch(/r\.get\('\/visits',\s*read,\s*phi,\s*visits\.list\)/)
    expect(src).toMatch(/r\.get\('\/patients\/:slug\/visits',\s*read,\s*phi,\s*c\.listVisits\)/)
    expect(src).toMatch(/r\.get\('\/patients\/:slug\/devices',\s*read,\s*phi,\s*c\.listDevices\)/)
    expect(src).toMatch(/r\.get\('\/patients\/:slug',\s*read,\s*phi,\s*c\.get\)/)
  })

  it('invoice and payment lists stay feature-only so canAccessPhi=false can still read redacted rows', () => {
    expect(src).toMatch(/r\.get\('\/invoices',\s*read,\s*invoices\.listInvoices\)/)
    expect(src).toMatch(/r\.get\('\/line-items',\s*read,\s*invoices\.listLineItems\)/)
    expect(src).toMatch(/r\.get\('\/payments',\s*read,\s*payments\.listPayments\)/)
    expect(src).not.toMatch(/r\.get\('\/invoices',\s*read,\s*phi/)
    expect(src).not.toMatch(/r\.get\('\/payments',\s*read,\s*phi/)
  })
})
