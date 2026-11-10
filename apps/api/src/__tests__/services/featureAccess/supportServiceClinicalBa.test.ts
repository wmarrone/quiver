import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { FindOperator, type DataSource } from 'typeorm'
import { Org } from '../../../entities/Org'
import { OrgRelationship } from '../../../entities/OrgRelationship'
import {
  isClinicalFeatureEnabledRow,
  loadActiveOutgoingSupportServiceEdges,
  supportServiceClinicalRequiresAllOutgoingBa,
} from '../../../services/featureAccess/supportServiceClinicalBa'

function isNullOperator(value: unknown): boolean {
  return value instanceof FindOperator && value.type === 'isNull'
}

const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code

describe('isClinicalFeatureEnabledRow', () => {
  it('is true for enabled clinical keys', () => {
    expect(
      isClinicalFeatureEnabledRow({ featureKey: 'cdr.clinical-review.read', enabled: true }),
    ).toBe(true)
    expect(isClinicalFeatureEnabledRow({ featureKey: 'bullseye.viewer', enabled: true })).toBe(true)
    expect(
      isClinicalFeatureEnabledRow({ featureKey: 'guest-workflow-access', enabled: true }),
    ).toBe(true)
  })

  it('is false for disabled clinical, operational, or unknown keys', () => {
    expect(
      isClinicalFeatureEnabledRow({ featureKey: 'cdr.clinical-review.read', enabled: false }),
    ).toBe(false)
    expect(
      isClinicalFeatureEnabledRow({ featureKey: 'operational.facilities.manage', enabled: true }),
    ).toBe(false)
    expect(isClinicalFeatureEnabledRow({ featureKey: 'not-a-feature', enabled: true })).toBe(false)
  })
})

describe('supportServiceClinicalRequiresAllOutgoingBa', () => {
  it('allows non-support-service orgs even with clinical and no edges', () => {
    expect(
      supportServiceClinicalRequiresAllOutgoingBa({
        orgType: networkType,
        clinicalEnabled: true,
        activeOutgoingSupportServiceEdges: [],
      }),
    ).toBe(true)
  })

  it('allows support service operational-only with no edges', () => {
    expect(
      supportServiceClinicalRequiresAllOutgoingBa({
        orgType: supportType,
        clinicalEnabled: false,
        activeOutgoingSupportServiceEdges: [],
      }),
    ).toBe(true)
  })

  it('rejects support service clinical with no edges', () => {
    expect(
      supportServiceClinicalRequiresAllOutgoingBa({
        orgType: supportType,
        clinicalEnabled: true,
        activeOutgoingSupportServiceEdges: [],
      }),
    ).toBe(false)
  })

  it('rejects support service clinical with only a non-BA edge', () => {
    expect(
      supportServiceClinicalRequiresAllOutgoingBa({
        orgType: supportType,
        clinicalEnabled: true,
        activeOutgoingSupportServiceEdges: [{ isHipaaBa: false }],
      }),
    ).toBe(false)
  })

  it('rejects support service clinical with mixed BA and non-BA edges', () => {
    expect(
      supportServiceClinicalRequiresAllOutgoingBa({
        orgType: supportType,
        clinicalEnabled: true,
        activeOutgoingSupportServiceEdges: [{ isHipaaBa: true }, { isHipaaBa: false }],
      }),
    ).toBe(false)
  })

  it('allows support service clinical when every outgoing edge is BA', () => {
    expect(
      supportServiceClinicalRequiresAllOutgoingBa({
        orgType: supportType,
        clinicalEnabled: true,
        activeOutgoingSupportServiceEdges: [{ isHipaaBa: true }, { isHipaaBa: true }],
      }),
    ).toBe(true)
  })
})

describe('loadActiveOutgoingSupportServiceEdges', () => {
  function loaderDs(args: {
    edges: Array<{
      id: number
      isHipaaBa: boolean
      targetOrgId: number
      deactivatedAt: Date | null
    }>
    orgs: Array<{ id: number; deactivatedAt: Date | null }>
  }): DataSource {
    return {
      getRepository: (entity: object) => {
        if (entity === OrgRelationship) {
          return {
            find: async () =>
              args.edges
                .filter((e) => e.deactivatedAt == null)
                .map((e) => ({ id: e.id, isHipaaBa: e.isHipaaBa, targetOrgId: e.targetOrgId })),
          }
        }
        if (entity === Org) {
          return {
            find: async (opts: { where?: Array<{ id: number; deactivatedAt?: unknown }> }) => {
              const clauses = opts.where ?? []
              return args.orgs
                .filter((org) =>
                  clauses.some(
                    (clause) =>
                      clause.id === org.id &&
                      !(isNullOperator(clause.deactivatedAt) && org.deactivatedAt != null),
                  ),
                )
                .map((org) => ({ id: org.id }))
            },
          }
        }
        throw new Error('unexpected repository')
      },
    } as unknown as DataSource
  }

  it('omits a deactivated edge', async () => {
    const ds = loaderDs({
      edges: [{ id: 1, isHipaaBa: true, targetOrgId: 9, deactivatedAt: new Date() }],
      orgs: [{ id: 9, deactivatedAt: null }],
    })
    await expect(loadActiveOutgoingSupportServiceEdges(ds, 3)).resolves.toEqual([])
  })

  it('omits an active edge whose target org is deactivated', async () => {
    const ds = loaderDs({
      edges: [
        { id: 1, isHipaaBa: true, targetOrgId: 9, deactivatedAt: null },
        { id: 2, isHipaaBa: false, targetOrgId: 8, deactivatedAt: null },
      ],
      orgs: [
        { id: 9, deactivatedAt: new Date() },
        { id: 8, deactivatedAt: null },
      ],
    })
    await expect(loadActiveOutgoingSupportServiceEdges(ds, 3)).resolves.toEqual([
      { id: 2, isHipaaBa: false },
    ])
  })
})
