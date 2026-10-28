import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// __tests__ → operatorDocs → src → api → apps → repo root
const opsPage = path.resolve(__dirname, '../../../../../docs/financial-month-to-date-operations.md')

function plannerSection(): string {
  const text = fs.readFileSync(opsPage, 'utf8')
  const start = text.indexOf('## Why this page does not match the VCP Planner')
  expect(start, 'planner comparison section is missing').toBeGreaterThanOrEqual(0)
  const next = text.indexOf('\n## ', start + 1)
  return text.slice(start, next === -1 ? undefined : next)
}

describe('financial operations page: planner month clocks', () => {
  it('names the bucket date and the completion clock', () => {
    const section = plannerSection()
    expect(section).toMatch(/calendar day Suno stored on the invoice/)
    expect(section).toMatch(/Central time \(America\/Chicago\)/)
  })

  it('does not say the planner uses finished months in UTC', () => {
    expect(plannerSection()).not.toMatch(/finished months in UTC/i)
  })
})
