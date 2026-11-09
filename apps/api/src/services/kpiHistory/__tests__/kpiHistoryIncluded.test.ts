import type { DataSource } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { Location } from '../../../entities/Location'
import { OperatingUnit } from '../../../entities/OperatingUnit'
import { Org } from '../../../entities/Org'
import { UNRESTRICTED_NONCLINICAL_SCOPE } from '../../authz/resolveNonclinicalScope'
import { listKpiHistoryBreakdown } from '../kpiHistoryBreakdown'
import { emptyKpiHistoryCatalog } from '../kpiHistoryTree'
import { resolveKpiHistoryScope, type KpiHistoryMembership } from '../kpiHistoryScopeService'

function membership(): KpiHistoryMembership {
  return {
    tree: {
      orgIds: [1, 2, 3],
      parentByPracticeId: new Map([
        [1, 10],
        [2, 10],
        [3, 10],
      ]),
      nodesByOrgId: new Map([[10, {}]]),
    } as unknown as KpiHistoryMembership['tree'],
    catalog: emptyKpiHistoryCatalog(),
    practiceBySlug: new Map([
      ['one', { id: 1, name: 'One', inactive: false }],
      ['empty', { id: 3, name: 'Empty', inactive: false }],
    ]),
    groupBySlug: new Map([
      ['north', { id: 10, name: 'North' }],
      ['vacant', { id: 11, name: 'Vacant' }],
    ]),
    viewIsPractice: false,
  }
}

function source(): DataSource {
  return {
    getRepository(entity: { name?: string }) {
      if (entity === Org || entity.name === 'Org') {
        return {
          findOne: async () => ({ id: 9, slug: 'hold', name: 'Hold' }),
          find: async () => [
            { id: 1, slug: 'one', name: 'One' },
            { id: 2, slug: 'two', name: 'Two' },
          ],
        }
      }
      if (entity === Location || entity.name === 'Location') {
        return {
          find: async () => [{ orgId: 1, id: 5, slug: 'main', name: 'Main', deactivatedAt: null }],
          findOne: async () => ({ id: 9, name: 'Other', orgId: 1 }),
        }
      }
      if (entity === OperatingUnit || entity.name === 'OperatingUnit') {
        return { find: async () => [] }
      }
      return { find: async () => [], findOne: async () => null }
    },
    query: async () => [{ orgId: 2 }],
  } as unknown as DataSource
}

describe('included practices', () => {
  it('leaves a practice with no location and no stored rows out of the organization and the group', async () => {
    const dataSource = source()
    const organization = await resolveKpiHistoryScope(dataSource, membership(), {
      kind: 'organization',
      hasPortfolio: true,
      nonclinicalScope: UNRESTRICTED_NONCLINICAL_SCOPE,
      effectiveOrgId: 9,
    })
    expect(organization).toMatchObject({
      ok: true,
      practiceIds: [1, 2],
      includedPracticeCount: 2,
    })
    const group = await resolveKpiHistoryScope(dataSource, membership(), {
      kind: 'practiceGroup',
      slug: 'north',
      hasPortfolio: true,
      nonclinicalScope: UNRESTRICTED_NONCLINICAL_SCOPE,
      effectiveOrgId: 9,
    })
    expect(group).toMatchObject({ ok: true, practiceIds: [1, 2], includedPracticeCount: 2 })
    const vacant = await resolveKpiHistoryScope(dataSource, membership(), {
      kind: 'practiceGroup',
      slug: 'vacant',
      hasPortfolio: true,
      nonclinicalScope: UNRESTRICTED_NONCLINICAL_SCOPE,
      effectiveOrgId: 9,
    })
    expect(vacant).toEqual({ ok: false, code: 'not_found' })
    const empty = await resolveKpiHistoryScope(dataSource, membership(), {
      kind: 'practice',
      slug: 'empty',
      hasPortfolio: true,
      nonclinicalScope: UNRESTRICTED_NONCLINICAL_SCOPE,
      effectiveOrgId: 9,
    })
    expect(empty).toEqual({ ok: false, code: 'not_found' })
  })

  it('lists practice locations and unattributed, and no unit when the practice has none', async () => {
    const children = await listKpiHistoryBreakdown(source(), {
      ok: true,
      kind: 'practice',
      slug: 'one',
      label: 'One',
      practiceIds: [1],
      locationIds: null,
    })
    expect(children?.map((child) => child.kind)).toEqual(['location', 'unattributed'])
    expect(children?.some((child) => child.kind === 'operatingUnit')).toBe(false)
  })

  it('defaults a unit-scoped caller to Your locations and rejects a wider scope', async () => {
    const units = {
      kind: 'units' as const,
      operatingUnitIds: [1],
      operatingUnitSlugs: ['unit'],
      locationIds: [5],
    }
    const input = {
      hasPortfolio: true,
      nonclinicalScope: units,
      effectiveOrgId: 9,
    }
    const yours = await resolveKpiHistoryScope(source(), membership(), input)
    expect(yours).toMatchObject({
      ok: true,
      kind: 'grantedLocations',
      label: 'Your locations',
      locationIds: [5],
    })
    const practice = await resolveKpiHistoryScope(source(), membership(), {
      ...input,
      kind: 'practice',
      slug: 'one',
    })
    const unattributed = await resolveKpiHistoryScope(source(), membership(), {
      ...input,
      kind: 'unattributed',
    })
    const none = await resolveKpiHistoryScope(source(), membership(), {
      ...input,
      nonclinicalScope: { kind: 'none' },
    })
    expect(practice).toEqual({ ok: false, code: 'out_of_unit' })
    expect(unattributed).toEqual({ ok: false, code: 'out_of_unit' })
    expect(none).toEqual({ ok: false, code: 'out_of_unit' })
    const ungranted = await resolveKpiHistoryScope(source(), membership(), {
      ...input,
      kind: 'location',
      slug: 'other-clinic',
    })
    expect(ungranted).toEqual({ ok: false, code: 'out_of_unit' })
  })

  it('lists each granted location', async () => {
    const children = await listKpiHistoryBreakdown(source(), {
      ok: true,
      kind: 'grantedLocations',
      slug: null,
      label: 'Your locations',
      practiceIds: [1],
      locationIds: [5, 0],
    })
    expect(children?.map((child) => child.label)).toEqual(['Main', 'Unattributed'])
  })
})
