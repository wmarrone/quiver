import { describe, expect, it } from 'vitest'

import {
  buildClinicalMeasureRows,
  groupRemMeasuresBySession,
  remSessionClinicalSummary,
  resolveRemPickerSlug,
} from '@/lib/remMeasureSessions'

function remMeasure(input: {
  slug: string
  earSide: 'left' | 'right'
  observedAt: string
  visitSlug?: string
  sessionId?: string
  deviceSlug?: string | null
}) {
  return {
    slug: input.slug,
    classCode: 'AUDM',
    typeCode: 'REMS',
    observedAt: input.observedAt,
    visitSlug: input.visitSlug ?? 'visit-1',
    deviceSlug: input.deviceSlug ?? null,
    dataSchemaVersion: 1,
    data: {
      earSide: input.earSide,
      curves: [{ kind: 'aided', points: [{ frequencyHz: 1000, levelDb: 70 }] }],
    },
    latestCapture:
      input.sessionId != null
        ? {
            slug: `cap-${input.slug}`,
            ehrRecordKind: 'noah_action',
            payloadHash: 'abc',
            lastSeenAt: input.observedAt,
            rawPayload: { _session: { session_id: input.sessionId } },
          }
        : null,
  }
}

describe('groupRemMeasuresBySession', () => {
  it('groups left and right REM measures from the same Noah session', () => {
    const groups = groupRemMeasuresBySession([
      remMeasure({
        slug: 'rems-right',
        earSide: 'right',
        observedAt: '2025-02-06T18:18:05.000Z',
        sessionId: 'noah-session-42',
      }),
      remMeasure({
        slug: 'rems-left',
        earSide: 'left',
        observedAt: '2025-02-06T18:18:12.000Z',
        sessionId: 'noah-session-42',
      }),
    ])

    expect(groups).toHaveLength(1)
    expect(groups[0]?.measureSlugs).toEqual(['rems-left', 'rems-right'])
    expect(groups[0]?.primarySlug).toBe('rems-left')
  })
})

describe('buildClinicalMeasureRows', () => {
  it('emits one row for a bilateral REM session', () => {
    const left = remMeasure({
      slug: 'rems-left',
      earSide: 'left',
      observedAt: '2025-02-06T18:18:12.000Z',
      sessionId: 'noah-session-42',
    })
    const right = remMeasure({
      slug: 'rems-right',
      earSide: 'right',
      observedAt: '2025-02-06T18:18:05.000Z',
      sessionId: 'noah-session-42',
    })
    const audg = {
      slug: 'audg-1',
      classCode: 'AUDM',
      typeCode: 'AUDG',
      observedAt: '2025-02-06T18:00:00.000Z',
      visitSlug: 'visit-1',
      deviceSlug: null,
      dataSchemaVersion: 1,
      data: { ears: [] },
      latestCapture: null,
    }

    const rows = buildClinicalMeasureRows([audg, right, left])

    expect(rows.filter((r) => r.kind === 'rem-session')).toHaveLength(1)
    expect(rows.filter((r) => r.kind === 'measure' && r.measure.typeCode === 'REMS')).toHaveLength(
      0,
    )
  })
})

describe('remSessionClinicalSummary', () => {
  it('summarizes ears and curve counts', () => {
    const group = groupRemMeasuresBySession([
      remMeasure({
        slug: 'rems-left',
        earSide: 'left',
        observedAt: '2025-02-06T18:18:12.000Z',
        sessionId: 'sess-1',
      }),
      remMeasure({
        slug: 'rems-right',
        earSide: 'right',
        observedAt: '2025-02-06T18:18:05.000Z',
        sessionId: 'sess-1',
      }),
    ])[0]!

    expect(remSessionClinicalSummary(group)).toBe('L + R · 2 REM curves')
  })
})

describe('resolveRemPickerSlug', () => {
  it('maps a sibling ear slug to the group primary slug', () => {
    const groups = groupRemMeasuresBySession([
      remMeasure({
        slug: 'rems-right',
        earSide: 'right',
        observedAt: '2025-02-06T18:18:05.000Z',
        sessionId: 'noah-session-42',
      }),
      remMeasure({
        slug: 'rems-left',
        earSide: 'left',
        observedAt: '2025-02-06T18:18:12.000Z',
        sessionId: 'noah-session-42',
      }),
    ])

    expect(resolveRemPickerSlug('rems-right', groups)).toBe('rems-left')
  })
})
