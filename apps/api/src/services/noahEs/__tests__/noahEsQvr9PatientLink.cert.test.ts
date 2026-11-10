import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import { isActivePatient, isNoahLinkActive } from '../../cdr/activePatient'
import { resolveNoahEsActionPatient } from '../noahEsEventPatientLookup'

const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa90'
const survivorGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb90'

function patient(overrides: Partial<CdrPatient> = {}): CdrPatient {
  return Object.assign(new CdrPatient(), {
    id: 11,
    orgId: 4,
    noahPatientGuid: guid,
    ehrSystem: 1,
    noahDeletedAt: null,
    noahMergedIntoPatientId: null,
    deactivatedAt: null,
    ...overrides,
  })
}

function lookup(input: {
  direct?: CdrPatient | null
  follow?: Array<{ kind: string; mergedIntoGuid: string | null }>
  survivorIds?: Array<{ id: number | string }>
  survivor?: CdrPatient | null
  linkTombs?: Array<{ kind: string }>
}) {
  const dataSource = {
    getRepository: () => ({
      findOne: async (query: { where: { noahPatientGuid?: string; id?: number } }) => {
        if (query.where.noahPatientGuid != null) return input.direct ?? null
        return input.survivor ?? null
      },
    }),
    query: async (sql: string) => {
      if (sql.includes('merged_into_guid')) return input.follow ?? []
      if (sql.includes('SELECT id')) return input.survivorIds ?? []
      if (sql.includes("kind IN ('deleted', 'merged')")) return input.linkTombs ?? []
      return []
    },
  }
  return resolveNoahEsActionPatient(dataSource as unknown as DataSource, 4, guid)
}

describe('isNoahLinkActive', () => {
  const live = {
    noahPatientGuid: guid,
    noahDeletedAt: null,
    noahMergedIntoPatientId: null,
  }

  it('rejects a Suno chart Noah has deleted even though the chart stays active', () => {
    const suno = {
      ehrSystem: 1,
      deactivatedAt: null,
      noahDeletedAt: new Date('2026-10-01T00:00:00.000Z'),
      noahMergedIntoPatientId: null,
    }
    expect(isActivePatient(suno)).toBe(true)
    expect(isNoahLinkActive({ ...live, noahDeletedAt: suno.noahDeletedAt }, false)).toBe(false)
    expect(isNoahLinkActive(live, true)).toBe(false)
    expect(isNoahLinkActive({ ...live, noahMergedIntoPatientId: 9 }, false)).toBe(false)
    expect(isNoahLinkActive({ ...live, noahPatientGuid: null }, false)).toBe(false)
    expect(isNoahLinkActive(live, false)).toBe(true)
  })
})

describe('resolveNoahEsActionPatient', () => {
  it('returns missing when the guid is empty or the row and the tomb are absent', async () => {
    const dataSource = {
      getRepository: () => ({ findOne: async () => null }),
      query: async () => [],
    }
    expect(
      (await resolveNoahEsActionPatient(dataSource as unknown as DataSource, 4, null)).status,
    ).toBe('missing')
    expect(
      (await resolveNoahEsActionPatient(dataSource as unknown as DataSource, 4, '  ')).status,
    ).toBe('missing')
    expect((await lookup({})).status).toBe('missing')
    expect((await lookup({ follow: [{ kind: 'deleted', mergedIntoGuid: null }] })).status).toBe(
      'missing',
    )
    expect((await lookup({ follow: [{ kind: 'merged', mergedIntoGuid: '  ' }] })).status).toBe(
      'missing',
    )
    expect(
      (
        await lookup({
          follow: [{ kind: 'merged', mergedIntoGuid: survivorGuid }],
          survivorIds: [],
        })
      ).status,
    ).toBe('missing')
    expect(
      (
        await lookup({
          follow: [{ kind: 'merged', mergedIntoGuid: survivorGuid }],
          survivorIds: [{ id: 22 }],
          survivor: null,
        })
      ).status,
    ).toBe('missing')
  })

  it('returns the direct patient only while the Noah link is live', async () => {
    const live = await lookup({ direct: patient() })
    expect(live.status).toBe('patient')
    if (live.status === 'patient') expect(live.patient.id).toBe(11)
    expect((await lookup({ direct: patient(), linkTombs: [{ kind: 'deleted' }] })).status).toBe(
      'patient_retired',
    )
    expect(
      (await lookup({ direct: patient({ noahDeletedAt: new Date('2026-10-01T00:00:00.000Z') }) }))
        .status,
    ).toBe('patient_retired')
  })

  it('returns a live survivor and retires a survivor whose link is dead', async () => {
    const live = await lookup({
      follow: [{ kind: 'merged', mergedIntoGuid: survivorGuid }],
      survivorIds: [{ id: 22 }],
      survivor: patient({ id: 22, noahPatientGuid: survivorGuid }),
    })
    expect(live).toMatchObject({ status: 'patient', patient: { id: 22 } })
    const retired = await lookup({
      follow: [{ kind: 'merged', mergedIntoGuid: survivorGuid }],
      survivorIds: [{ id: 22 }],
      survivor: patient({ id: 22, noahPatientGuid: survivorGuid }),
      linkTombs: [{ kind: 'deleted' }],
    })
    expect(retired.status).toBe('patient_retired')
  })
})
