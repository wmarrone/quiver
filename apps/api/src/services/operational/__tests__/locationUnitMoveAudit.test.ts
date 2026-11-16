import { describe, expect, it } from 'vitest'
import type { EntityManager } from 'typeorm'
import { OperatingUnit } from '../../../entities/OperatingUnit'
import { OperatingUnitMemberLocation } from '../../../entities/OperatingUnitMemberLocation'
import { locationUnitMoveFields } from '../locationUnitMoveAudit'

type UnitRow = { id: number; slug: string }
type LinkRow = { groupUnitId: number; locationId: number }

function idsOf(value: number[] | { value?: number[] }): number[] {
  return Array.isArray(value) ? value : (value.value ?? [])
}

function manager(units: UnitRow[], links: LinkRow[]): EntityManager {
  return {
    getRepository(entity: unknown) {
      if (entity === OperatingUnit) {
        return {
          findOne: async ({ where }: { where: { id: number } }) =>
            units.find((unit) => unit.id === where.id) ?? null,
          find: async ({ where }: { where: { id: number[] | { value?: number[] } } }) =>
            units.filter((unit) => idsOf(where.id).includes(unit.id)),
        }
      }
      if (entity === OperatingUnitMemberLocation) {
        return {
          find: async () => links,
        }
      }
      throw new Error('unexpected repository')
    },
  } as unknown as EntityManager
}

describe('locationUnitMoveFields', () => {
  it('names a deactivated previous unit and the group memberships a move will drop', async () => {
    const fields = await locationUnitMoveFields(
      manager(
        [
          { id: 1, slug: 'oldunit' },
          { id: 2, slug: 'newunit' },
          { id: 9, slug: 'groupa' },
        ],
        [{ groupUnitId: 9, locationId: 4 }],
      ),
      { locationIds: [4], previousUnitId: 1, nextUnitId: 2 },
    )
    expect(fields).toEqual({
      operatingUnit: { from: 'oldunit', to: 'newunit' },
      removedGroupUnitSlugs: ['groupa'],
    })
  })

  it('logs a create as from null and drops no memberships when the next unit is empty', async () => {
    const fields = await locationUnitMoveFields(manager([{ id: 2, slug: 'newunit' }], []), {
      locationIds: [4],
      previousUnitId: null,
      nextUnitId: null,
    })
    expect(fields).toEqual({
      operatingUnit: { from: null, to: null },
      removedGroupUnitSlugs: [],
    })
  })

  it('keeps a missing previous unit as null and drops no groups when the location has none', async () => {
    const fields = await locationUnitMoveFields(manager([{ id: 2, slug: 'newunit' }], []), {
      locationIds: [4, 4],
      previousUnitId: 99,
      nextUnitId: 2,
    })
    expect(fields).toEqual({
      operatingUnit: { from: null, to: 'newunit' },
      removedGroupUnitSlugs: [],
    })
  })

  it('drops no memberships when the move names no location', async () => {
    const fields = await locationUnitMoveFields(manager([{ id: 2, slug: 'newunit' }], []), {
      locationIds: [],
      previousUnitId: null,
      nextUnitId: 2,
    })
    expect(fields).toEqual({
      operatingUnit: { from: null, to: 'newunit' },
      removedGroupUnitSlugs: [],
    })
  })
})
