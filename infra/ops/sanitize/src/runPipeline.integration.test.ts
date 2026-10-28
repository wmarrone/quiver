import { describe, expect, it } from 'vitest'
import { isImpersonationOnlyAuthDomain } from '@quiver/types'
import { runWritableFixture } from './pipelineFixture.js'

describe('runPipeline integration', () => {
  it('sanitizes a fixture and refuses a walk with no qualifying patient (QVR-19-AC2, AC3, AC8, AC24, AC33)', async () => {
    const run = await runWritableFixture()
    const updates = run.sql.filter((sql) => sql.includes('UPDATE'))
    const text = updates.join('\n')
    for (const column of [
      'owner_active_target',
      'mystery_gen',
      'event_at',
      'active_flag',
      'visit_anchor_at',
      'cdr_primary_ehr_id',
      'open_slot',
    ]) {
      expect(text).not.toContain(column)
    }
    expect(run.sql.some((sql) => sql.includes('NOT IN (-1, 0)'))).toBe(true)
    expect(
      run.sql.some((sql) => sql.includes('DROP TRIGGER IF EXISTS `before_delete_session`')),
    ).toBe(true)
    expect(run.params.flat()).toContain('{}')
    expect(run.params.flat()).toContain('')
    const domains = run.params
      .filter((row) => row.includes('cognito_native'))
      .map((row) => String(row[0]))
    expect(domains.length).toBeGreaterThan(0)
    for (const domain of domains) expect(isImpersonationOnlyAuthDomain(domain)).toBe(true)
    await expect(runWritableFixture('none')).rejects.toThrow(/no practice-walk row/)
  })
})
