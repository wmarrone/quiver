import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('queued cohort recompute range', () => {
  it('writes the queued payload and does not widen it', () => {
    const handler = readFileSync(join(__dirname, '../scheduledWorkHandlers.ts'), 'utf8')
    const start = handler.indexOf('async function runPatientCohortRecompute')
    const end = handler.indexOf('export function handlerFailureCode')
    const body = handler.slice(start, end)
    expect(body).toContain('from: run.details.from')
    expect(body).toContain('to: run.details.to')
    expect(body).toContain('writeIntent: false')
    expect(body).not.toContain('resolveKpiHistoryWindow')

    const guarded = readFileSync(join(__dirname, '../../rpt/runGuardedCohortRecompute.ts'), 'utf8')
    expect(guarded).toContain('from: input.from')
    expect(guarded).toContain('to: input.to')
    expect(guarded).toContain('parseCalendarMonth(input.from)')
    expect(guarded).toContain('parseCalendarMonth(input.to)')
  })
})
