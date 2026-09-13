import { describe, expect, it } from 'vitest'
import { cdrInboundDropsResponseSchema } from '../schemas/cdrInboundDrops.js'

const fixture = {
  drops: [
    {
      slug: 'dropslugxxxxxxxxxxxx',
      sourceKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      sourceVersionId: 'v1',
      kind: 'patient',
      deliveryId: '2026_09_02_02_00_00',
      objectBytes: 120,
      rowCount: 2,
      rowsUnassigned: 0,
      rowsMalformed: 0,
      practiceCount: 2,
      status: 'ok',
      failureReason: null,
      receivedAt: '2026-09-02T02:10:00.000Z',
      splitFinishedAt: '2026-09-02T02:11:00.000Z',
      countMismatch: false,
      files: [
        {
          slug: 'fileslugxxxxxxxxxxxx',
          sunoPracticeId: '1333',
          kind: 'patient',
          splitS3Key: 'cdr/suno/split/1333/patient/2026_09_02_02_00_00_v1.csv',
          rowCount: 1,
          minSourceUpdatedAt: null,
          maxSourceUpdatedAt: null,
          status: 'ok',
          orgSlug: 'arrow',
          orgName: 'Arrow',
        },
      ],
    },
  ],
  missingTypeWarnings: [
    { nightKey: '2026-09-02', missingKinds: ['refund'], noDrop: false },
  ],
  truncated: false,
  listedCount: 1,
}

describe('cdrInboundDropsResponseSchema', () => {
  it('parses a mapped GET fixture', () => {
    expect(cdrInboundDropsResponseSchema.parse(fixture).drops).toHaveLength(1)
  })

  it('rejects a payload missing truncated/listedCount', () => {
    const { truncated: _t, listedCount: _c, ...rest } = fixture
    expect(cdrInboundDropsResponseSchema.safeParse(rest).success).toBe(false)
  })

  it('rejects headerLine on a drop (not on the admin GET)', () => {
    const withHeader = {
      ...fixture,
      drops: [{ ...fixture.drops[0]!, headerLine: 'practice_id,patient_id' }],
    }
    expect(cdrInboundDropsResponseSchema.safeParse(withHeader).success).toBe(false)
  })
})
