import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrPatientMeasure } from '../../../entities/CdrPatientMeasure'
import { CdrSourceCapture } from '../../../entities/CdrSourceCapture'
import { loadAsiMeasureContext } from '../../arrowSpeechIndex/asiComputeLoad'
import { loadBullseyeMeasureContext } from '../bullseyeComputeLoad'

const observedAt = new Date('2026-03-01T15:00:00.000Z')

function rem(earSide: 'left' | 'right', frequencyHz: number, levelDb: number) {
  return {
    noahStandardVersion: '500',
    earSide,
    targetGains: [{ frequencyHz, levelDb }],
    signalLevelDbSpl: 65,
    targetMode: 'gain' as const,
    curves: [
      {
        kind: 'aided' as const,
        signalLevelDbSpl: 65,
        points: [{ frequencyHz, levelDb, inputDb: 54, outputDb: levelDb }],
      },
    ],
  }
}

function measure(overrides: Partial<CdrPatientMeasure>): CdrPatientMeasure {
  return Object.assign(new CdrPatientMeasure(), {
    id: overrides.slug,
    orgId: 4,
    patientId: 9,
    typeCode: 'REMS',
    visitId: 'visit-1',
    observedAt,
    ehrSessionId: 'session-a',
    data: rem('left', 1000, 60),
    ...overrides,
  })
}

function dataSource(measures: CdrPatientMeasure[]): DataSource & { asked: unknown[] } {
  const patient = Object.assign(new CdrPatient(), { id: 9, orgId: 4, slug: 'patient-1' })
  const asked: unknown[] = []
  const measureRepo = {
    findOne: async ({ where }: { where: { slug?: string } }) =>
      measures.find((row) => row.slug === where.slug) ?? null,
    find: async () => measures.filter((row) => row.typeCode === 'REMS'),
    createQueryBuilder() {
      const params: Record<string, unknown> = {}
      const qb = {
        where(_clause: string, next?: Record<string, unknown>) {
          Object.assign(params, next)
          return qb
        },
        andWhere(_clause: string, next?: Record<string, unknown>) {
          Object.assign(params, next)
          return qb
        },
        getOne: async () => {
          const row = measures.find((item) => item.slug === params.slug) ?? null
          if (row?.deactivatedAt != null) return null
          return row
        },
      }
      return qb
    },
  }
  return {
    asked,
    getRepository: (entity: unknown) => {
      asked.push(entity)
      if (entity === CdrSourceCapture) {
        throw new Error('raw capture loaded')
      }
      if (entity === CdrPatient) return { findOne: async () => patient }
      if (entity === CdrPatientMeasure) return measureRepo
      throw new Error(`unexpected repo ${String(entity)}`)
    },
  } as unknown as DataSource & { asked: unknown[] }
}

const params = {
  orgId: 4,
  patientSlug: 'patient-1',
  audgMeasureSlug: 'audg',
  remsMeasureSlug: 'rem-left',
}

function sessionFixtures(): CdrPatientMeasure[] {
  return [
    measure({
      slug: 'audg',
      typeCode: 'AUDG',
      visitId: null,
      ehrSessionId: null,
      data: { ears: [] },
    }),
    measure({
      slug: 'rem-left',
      ehrSessionId: 'session-a',
      data: rem('left', 1000, 60),
    }),
    measure({
      slug: 'rem-right-same',
      ehrSessionId: 'session-a',
      data: rem('right', 1000, 70),
    }),
    measure({
      slug: 'rem-other-session',
      ehrSessionId: 'session-b',
      data: rem('right', 2000, 80),
    }),
  ]
}

describe('NOAH session grouping without a raw payload', () => {
  it('Bullseye groups real-ear curves by ehr_session_id', async () => {
    const source = dataSource(sessionFixtures())
    const loaded = await loadBullseyeMeasureContext(source, params)
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(loaded.measurements?.targetRem.right[1000]).toBeDefined()
    expect(loaded.measurements?.targetRem.right[2000]).toBeUndefined()
    expect(source.asked).not.toContain(CdrSourceCapture)
  })

  it('Arrow Speech Index groups real-ear curves by ehr_session_id', async () => {
    const source = dataSource(sessionFixtures())
    const loaded = await loadAsiMeasureContext(source, params)
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(loaded.measurements.targetRemPrimary.right[1000]).toBeDefined()
    expect(loaded.measurements.targetRemPrimary.right[2000]).toBeUndefined()
    expect(source.asked).not.toContain(CdrSourceCapture)
  })
})
