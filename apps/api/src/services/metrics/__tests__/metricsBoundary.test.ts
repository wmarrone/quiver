import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const financialDir = join(__dirname, '../../financial')
const vcpDir = join(__dirname, '../../vcp')
const kpiHistoryDir = join(__dirname, '../../kpiHistory')

/**
 * Files already reviewed. A new file under financial or vcp that names a
 * billing table or an excluded invoice status has to be added here on purpose.
 */
const ALLOW = new Set([
  'vcp/vcpHearingTestEvents.ts',
  'vcp/vcpPlannerTestAppointmentOutcomeActuals.ts',
])

const FORBIDDEN = [
  /\bcdr_invoice\b/,
  /\bcdr_payment\b/,
  /\bcdr_adjustment\b/,
  /status\s*=\s*'draft'/,
  /status\s*=\s*'canceled'/,
  /NOT IN \('(?:draft|canceled)'\)/,
  /'draft',\s*'canceled'/,
  /'canceled',\s*'draft'/,
]

function filesUnder(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === '__tests__' || name === 'node_modules') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...filesUnder(path))
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) out.push(path)
  }
  return out
}

describe('services/metrics boundary', () => {
  it('financial, vcp, and kpi history files do not bypass the shared invoice scope', () => {
    const root = join(__dirname, '../../')
    const hits: string[] = []
    for (const file of [
      ...filesUnder(financialDir),
      ...filesUnder(vcpDir),
      ...filesUnder(kpiHistoryDir),
    ]) {
      const rel = relative(root, file)
      if (ALLOW.has(rel)) continue
      const text = readFileSync(file, 'utf8')
      for (const pattern of FORBIDDEN) {
        if (pattern.test(text)) hits.push(`${rel} ${pattern.source}`)
      }
    }
    expect(hits).toEqual([])
  })

  it('names adjustment_type only in the netting helper, plus the Other-count allowlist', () => {
    const root = join(__dirname, '../../')
    const allow = new Set(['metrics/priceConcessions.ts'])
    const hits: string[] = []
    for (const file of [
      ...filesUnder(join(__dirname, '..')),
      ...filesUnder(vcpDir),
      ...filesUnder(kpiHistoryDir),
    ]) {
      const rel = relative(root, file)
      if (allow.has(rel)) continue
      const text = readFileSync(file, 'utf8')
      if (/\badjustment_type\b/.test(text)) hits.push(rel)
    }
    expect(hits).toEqual([])
  })
})
