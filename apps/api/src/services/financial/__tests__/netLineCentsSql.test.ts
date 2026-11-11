import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOTS = [
  join(__dirname, '..'),
  join(__dirname, '../../metrics'),
  join(__dirname, '../../kpiHistory'),
  join(__dirname, '../../vcp'),
]

/**
 * Gross line amount. Invoiced, Upcoming, the billing queue, ledgers, and
 * delivered revenue use netLineCentsSql. These trees must not mention the
 * gross column. The invoice-header writer and fee-mapping admin stay gross
 * and live under cdr/, outside this scan. The `total_amount_cents >= 0`
 * eligibility filter is built in @quiver/definitions, not here.
 */
const ALLOW = new Set<string>()

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name === '__tests__') continue
      out.push(...sourceFiles(path))
      continue
    }
    if (name.endsWith('.ts')) out.push(path)
  }
  return out
}

describe('net line cents', () => {
  it('does not read the gross line amount outside the shared helper', () => {
    const offenders: string[] = []
    for (const file of ROOTS.flatMap(sourceFiles)) {
      if (ALLOW.has(file)) continue
      const text = readFileSync(file, 'utf8')
      if (/total_amount_cents|totalAmountCents/.test(text)) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })
})
