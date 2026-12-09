import { describe, expect, it } from 'vitest'
import type { ArrowMatch } from '../src/arrowContract.js'
import { formatLastSyncLine } from '../src/lastSyncFormat.js'

const NOW = Date.parse('2026-12-09T18:00:00.000Z')

function match(
  orgSlug: string,
  lastSyncStatus: ArrowMatch['lastSyncStatus'],
  lastSyncAt: string | null,
  locationSlug = 'loc1',
): ArrowMatch {
  return {
    orgSlug,
    orgName: `Org ${orgSlug}`,
    locationSlug,
    locationName: `Loc ${locationSlug}`,
    lastSyncStatus,
    lastSyncAt,
  }
}

describe('formatLastSyncLine (QVR-245 AC 7)', () => {
  it('formats single-org succeeded timestamps cleanly and clamps future or <60s timestamps', () => {
    expect(
      formatLastSyncLine([match('org1', 'succeeded', '2026-12-09T18:05:00.000Z')], NOW),
    ).toBe('Last synced just now.')
    expect(
      formatLastSyncLine([match('org1', 'succeeded', '2026-12-09T17:59:30.000Z')], NOW),
    ).toBe('Last synced just now.')
    expect(
      formatLastSyncLine([match('org1', 'succeeded', '2026-12-09T17:59:00.000Z')], NOW),
    ).toBe('Last synced 1 minute ago.')
    expect(
      formatLastSyncLine([match('org1', 'succeeded', '2026-12-09T17:48:00.000Z')], NOW),
    ).toBe('Last synced 12 minutes ago.')
    expect(
      formatLastSyncLine([match('org1', 'succeeded', '2026-12-09T17:00:00.000Z')], NOW),
    ).toBe('Last synced 1 hour ago.')
    expect(
      formatLastSyncLine([match('org1', 'succeeded', '2026-12-09T15:00:00.000Z')], NOW),
    ).toBe('Last synced 3 hours ago.')
    expect(
      formatLastSyncLine([match('org1', 'succeeded', '2026-12-08T18:00:00.000Z')], NOW),
    ).toBe('Last synced 1 day ago.')
    expect(
      formatLastSyncLine([match('org1', 'succeeded', '2026-12-06T18:00:00.000Z')], NOW),
    ).toBe('Last synced 3 days ago.')
  })

  it('maps single-org failed, partial, null, and unparseable timestamps accurately', () => {
    expect(formatLastSyncLine([match('org1', 'failed', null)], NOW)).toBe(
      'The last sync had a problem. New bookings may be delayed.',
    )
    expect(formatLastSyncLine([match('org1', 'partial', null)], NOW)).toBe(
      'The last sync had a problem. New bookings may be delayed.',
    )
    expect(formatLastSyncLine([match('org1', null, null)], NOW)).toBe(
      'Last sync time unavailable.',
    )
    expect(formatLastSyncLine([], NOW)).toBe('Last sync time unavailable.')
    expect(formatLastSyncLine([match('org1', 'succeeded', null)], NOW)).toBe(
      'The last sync had a problem. New bookings may be delayed.',
    )
    expect(formatLastSyncLine([match('org1', 'succeeded', 'not-a-date')], NOW)).toBe(
      'The last sync had a problem. New bookings may be delayed.',
    )
  })

  it('aggregates multi-org matches by deduplicating orgSlug, picking oldest clean time, and surfacing problems on mixed pairs', () => {
    // 2 clean orgs -> oldest timestamp wins
    expect(
      formatLastSyncLine(
        [
          match('org1', 'succeeded', '2026-12-09T17:50:00.000Z'),
          match('org2', 'succeeded', '2026-12-09T17:30:00.000Z'),
        ],
        NOW,
      ),
    ).toBe('Last synced 30 minutes ago.')

    // Clean + failed/partial -> problem
    expect(
      formatLastSyncLine(
        [
          match('org1', 'succeeded', '2026-12-09T17:50:00.000Z'),
          match('org2', 'failed', null),
        ],
        NOW,
      ),
    ).toBe('The last sync had a problem. New bookings may be delayed.')
    expect(
      formatLastSyncLine(
        [
          match('org1', 'succeeded', '2026-12-09T17:50:00.000Z'),
          match('org2', 'partial', null),
        ],
        NOW,
      ),
    ).toBe('The last sync had a problem. New bookings may be delayed.')

    // Mixed [succeeded, null] -> problem wording (plan + Thomas decision)
    expect(
      formatLastSyncLine(
        [
          match('org1', 'succeeded', '2026-12-09T17:50:00.000Z'),
          match('org2', null, null),
        ],
        NOW,
      ),
    ).toBe('The last sync had a problem. New bookings may be delayed.')

    // Both null -> unavailable
    expect(
      formatLastSyncLine([match('org1', null, null), match('org2', null, null)], NOW),
    ).toBe('Last sync time unavailable.')

    // Duplicate orgSlug (two locations in same org) deduplicated
    expect(
      formatLastSyncLine(
        [
          match('org1', 'succeeded', '2026-12-09T17:55:00.000Z', 'loc1'),
          match('org1', 'succeeded', '2026-12-09T17:55:00.000Z', 'loc2'),
        ],
        NOW,
      ),
    ).toBe('Last synced 5 minutes ago.')
  })
})
