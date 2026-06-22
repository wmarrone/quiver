import { describe, expect, it } from 'vitest'
import { VISIT_DURATION_MINUTES_SQL } from '../vcpVisitDuration.js'

describe('VISIT_DURATION_MINUTES_SQL', () => {
  it('uses scheduled slot length and appointment-type default, not started/ended', () => {
    expect(VISIT_DURATION_MINUTES_SQL).toContain('visit.scheduled_at')
    expect(VISIT_DURATION_MINUTES_SQL).toContain('visit.scheduled_end_at')
    expect(VISIT_DURATION_MINUTES_SQL).toContain('apt.default_duration_seconds')
    expect(VISIT_DURATION_MINUTES_SQL).not.toContain('visit.started_at')
    expect(VISIT_DURATION_MINUTES_SQL).not.toContain('visit.ended_at')
  })
})
