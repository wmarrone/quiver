import { describe, expect, it } from 'vitest'
import type { NoahClinicalActionSource } from '../../../cdr/adapters/suno/noahClinicalAction'
import {
  mergeNoahMeasureByRank,
  noahSourceRank,
  NOAH_CLINICAL_SOURCE_RANK,
  parseStoredNoahSource,
  type NoahMeasureMergeFields,
} from '../noahMeasureSourceRank'

const richEars = [
  {
    earSide: 'left',
    tonePoints: [
      { frequencyHz: 500, levelDb: 20, status: 'Normal', masked: false },
      { frequencyHz: 1000, levelDb: 25, status: 'Normal', masked: false },
      { frequencyHz: 2000, levelDb: 30, status: 'Normal', masked: false },
    ],
  },
]

const thinEars = [
  {
    earSide: 'left',
    tonePoints: [{ frequencyHz: 1000, levelDb: 25, status: 'Normal', masked: false }],
  },
]

function fields(
  partial: Partial<NoahMeasureMergeFields> & Pick<NoahMeasureMergeFields, 'data' | 'noahSource'>,
): NoahMeasureMergeFields {
  return {
    visitId: null,
    deviceId: null,
    observedAt: new Date('2024-12-20T21:16:01.000Z'),
    ehrCreatedAt: null,
    ehrUpdatedAt: null,
    sourceCaptureId: '10',
    ...partial,
  }
}

describe('noahSourceRank', () => {
  it('orders HIMSA ES above KB export above Suno API', () => {
    expect(noahSourceRank('noah_es_api')).toBeGreaterThan(noahSourceRank('noah_kb_export'))
    expect(noahSourceRank('noah_kb_export')).toBeGreaterThan(noahSourceRank('suno_api'))
  })
})

describe('parseStoredNoahSource', () => {
  it('throws on an unknown stored source', () => {
    expect(() => parseStoredNoahSource('csv_feed')).toThrow(/Unknown stored noah_source/)
  })
})

describe('mergeNoahMeasureByRank', () => {
  it('a lower-ranked write cannot clear a populated data key', () => {
    const existing = fields({
      noahSource: 'noah_kb_export',
      data: { ears: richEars, noahStandardVersion: '500' },
      sourceCaptureId: 'kb-capture',
    })
    const incoming = fields({
      noahSource: 'suno_api',
      data: { ears: thinEars, noahStandardVersion: '500' },
      sourceCaptureId: 'suno-capture',
    })

    const { row, applied } = mergeNoahMeasureByRank({
      existing,
      incoming,
      incomingSource: 'suno_api',
      captureWasNew: true,
    })

    expect(applied).toBe('skip')
    expect(row.data.ears).toEqual(richEars)
    expect(row.noahSource).toBe('noah_kb_export')
    expect(row.sourceCaptureId).toBe('kb-capture')
  })

  it('a no-op lower-rank fill does not save a write', () => {
    const existing = fields({
      noahSource: 'noah_kb_export',
      data: { ears: richEars },
      visitId: '1',
      deviceId: 2,
    })
    const incoming = fields({
      noahSource: 'suno_api',
      data: { ears: thinEars },
      visitId: '99',
      deviceId: 7,
    })

    const { row, applied } = mergeNoahMeasureByRank({
      existing,
      incoming,
      incomingSource: 'suno_api',
      captureWasNew: true,
    })

    expect(applied).toBe('skip')
    expect(row).toBe(existing)
    expect(row.visitId).toBe('1')
    expect(row.deviceId).toBe(2)
  })

  it('fills a missing top-level data key from a lower-ranked write', () => {
    const existing = fields({
      noahSource: 'noah_kb_export',
      data: { ears: richEars },
    })
    const incoming = fields({
      noahSource: 'suno_api',
      data: { ears: thinEars, privateBlobEnrichment: { format: 2 } },
    })

    const { row, applied } = mergeNoahMeasureByRank({
      existing,
      incoming,
      incomingSource: 'suno_api',
      captureWasNew: true,
    })

    expect(applied).toBe('fill')
    expect(row.data.ears).toEqual(richEars)
    expect(row.data.privateBlobEnrichment).toEqual({ format: 2 })
    expect(row.noahSource).toBe('noah_kb_export')
  })

  it('a higher-ranked write replaces data and stamps noah_source', () => {
    const existing = fields({
      noahSource: 'suno_api',
      data: { ears: thinEars },
      sourceCaptureId: 'suno-capture',
    })
    const incoming = fields({
      noahSource: 'noah_kb_export',
      data: { ears: richEars },
      sourceCaptureId: 'kb-capture',
    })

    const { row, applied } = mergeNoahMeasureByRank({
      existing,
      incoming,
      incomingSource: 'noah_kb_export',
      captureWasNew: true,
    })

    expect(applied).toBe('full')
    expect(row.data.ears).toEqual(richEars)
    expect(row.noahSource).toBe('noah_kb_export')
    expect(row.sourceCaptureId).toBe('kb-capture')
  })

  it('same-rank replay is a no-op even when incoming data differs', () => {
    const existing = fields({
      noahSource: 'suno_api',
      data: { ears: richEars },
      sourceCaptureId: 'orig',
    })
    const incoming = fields({
      noahSource: 'suno_api',
      data: { ears: thinEars },
      sourceCaptureId: 'replay',
    })

    const { row, applied } = mergeNoahMeasureByRank({
      existing,
      incoming,
      incomingSource: 'suno_api',
      captureWasNew: false,
    })

    expect(applied).toBe('skip')
    expect(row.data.ears).toEqual(richEars)
    expect(row.sourceCaptureId).toBe('orig')
  })

  it('same-rank new capture hash applies', () => {
    const existing = fields({
      noahSource: 'suno_api',
      data: { ears: thinEars },
      sourceCaptureId: 'old',
    })
    const incoming = fields({
      noahSource: 'suno_api',
      data: { ears: richEars, privateBlobEnrichment: { format: 2 } },
      sourceCaptureId: 'new',
    })

    const { row, applied } = mergeNoahMeasureByRank({
      existing,
      incoming,
      incomingSource: 'suno_api',
      captureWasNew: true,
    })

    expect(applied).toBe('full')
    expect(row.data.ears).toEqual(richEars)
    expect(row.sourceCaptureId).toBe('new')
  })

  it('lower rank fills a null visitId and deviceId without touching populated data keys', () => {
    const existing = fields({
      noahSource: 'noah_kb_export',
      data: { ears: richEars },
      visitId: null,
      deviceId: null,
    })
    const incoming = fields({
      noahSource: 'suno_api',
      data: { ears: thinEars },
      visitId: '99',
      deviceId: 7,
    })

    const { row, applied } = mergeNoahMeasureByRank({
      existing,
      incoming,
      incomingSource: 'suno_api',
      captureWasNew: true,
    })

    expect(applied).toBe('fill')
    expect(row.visitId).toBe('99')
    expect(row.deviceId).toBe(7)
    expect(row.data.ears).toEqual(richEars)
  })

  it('does not fill observedAt or clear deactivatedAt from a lower-ranked write', () => {
    const observedAt = new Date('2024-12-20T21:16:01.000Z')
    const deactivatedAt = new Date('2025-01-01T00:00:00.000Z')
    const existing = fields({
      noahSource: 'noah_kb_export',
      data: { ears: richEars },
      visitId: null,
      deviceId: null,
      observedAt,
      deactivatedAt,
      ehrUpdatedAt: null,
    })
    const incoming = fields({
      noahSource: 'suno_api',
      data: { ears: thinEars },
      visitId: '99',
      deviceId: 7,
      observedAt: new Date('2024-12-21T00:00:00.000Z'),
      ehrUpdatedAt: new Date('2024-12-21T00:00:00.000Z'),
      deactivatedAt: null,
    })

    const { row, applied } = mergeNoahMeasureByRank({
      existing,
      incoming,
      incomingSource: 'suno_api',
      captureWasNew: true,
    })

    expect(applied).toBe('fill')
    expect(row.visitId).toBe('99')
    expect(row.deviceId).toBe(7)
    expect(row.data.ears).toEqual(richEars)
    expect(row.observedAt).toBe(observedAt)
    expect(row.ehrUpdatedAt).toBeNull()
    expect(row.deactivatedAt).toBe(deactivatedAt)
    expect(row.noahSource).toBe('noah_kb_export')
  })

  it('stamps noah_source from incoming when there is no existing row', () => {
    const incoming = fields({
      noahSource: 'noah_kb_export',
      data: { ears: richEars },
    })

    const { row, applied } = mergeNoahMeasureByRank({
      existing: null,
      incoming,
      incomingSource: 'noah_kb_export',
      captureWasNew: true,
    })

    expect(applied).toBe('full')
    expect(row.noahSource).toBe('noah_kb_export')
    expect(row.data.ears).toEqual(richEars)
  })

  it('takes incoming data when existing data is empty', () => {
    const existing = fields({
      noahSource: 'noah_kb_export',
      data: {},
    })
    const incoming = fields({
      noahSource: 'suno_api',
      data: { ears: thinEars },
    })

    const { row, applied } = mergeNoahMeasureByRank({
      existing,
      incoming,
      incomingSource: 'suno_api',
      captureWasNew: true,
    })

    expect(applied).toBe('fill')
    expect(row.data.ears).toEqual(thinEars)
    expect(row.noahSource).toBe('noah_kb_export')
  })

  it('fails loud on an unknown stored noah_source', () => {
    const existing = fields({
      noahSource: 'not_a_source',
      data: { ears: richEars },
    })
    const incoming = fields({
      noahSource: 'suno_api',
      data: { ears: thinEars },
    })

    expect(() =>
      mergeNoahMeasureByRank({
        existing,
        incoming,
        incomingSource: 'suno_api',
        captureWasNew: true,
      }),
    ).toThrow(/Unknown stored noah_source/)
  })

  it('assigns a rank to every NoahClinicalActionSource member', () => {
    const ranks: Record<NoahClinicalActionSource, number> = NOAH_CLINICAL_SOURCE_RANK
    for (const source of Object.keys(ranks) as NoahClinicalActionSource[]) {
      expect(noahSourceRank(source)).toBe(ranks[source])
    }
  })
})
