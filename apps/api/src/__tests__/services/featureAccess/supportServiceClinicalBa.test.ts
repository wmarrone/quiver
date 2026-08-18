import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import {
  isClinicalFeatureEnabledRow,
  supportServiceClinicalRequiresAllOutgoingBa,
} from '../../../services/featureAccess/supportServiceClinicalBa'

const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code

describe('isClinicalFeatureEnabledRow', () => {
  it('is true for enabled clinical keys', () => {
    expect(
      isClinicalFeatureEnabledRow({ featureKey: 'cdr.clinical-review.read', enabled: true }),
    ).toBe(true)
    expect(isClinicalFeatureEnabledRow({ featureKey: 'bullseye.viewer', enabled: true })).toBe(true)
    expect(isClinicalFeatureEnabledRow({ featureKey: 'guest-workflow-access', enabled: true })).toBe(
      true,
    )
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
