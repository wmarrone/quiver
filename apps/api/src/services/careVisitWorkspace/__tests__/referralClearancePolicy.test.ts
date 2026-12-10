import { describe, expect, it } from 'vitest'
import {
  ACTIVE_REFERRAL_CLEARANCE_POLICY,
  canActorClearOrCorrectReferral,
  resolveWorkspaceCapabilities,
  type CareVisitWorkspaceActor,
  type ReferralClearancePolicyMode,
} from '../referralClearancePolicy'
import { validateResultsOutcomeTransition } from '../resultsOutcomeTransition'

const PROVIDER: CareVisitWorkspaceActor = {
  homeUserId: 10,
  homeRoleKeys: ['practice_provider'],
  actingAsUserId: null,
}

const MANAGER_AND_PROVIDER: CareVisitWorkspaceActor = {
  homeUserId: 11,
  homeRoleKeys: ['practice_manager', 'practice_provider'],
  actingAsUserId: null,
}

const PCC: CareVisitWorkspaceActor = {
  homeUserId: 12,
  homeRoleKeys: ['practice_pcc'],
  actingAsUserId: null,
}

const IMPERSONATED_PROVIDER: CareVisitWorkspaceActor = {
  homeUserId: 10,
  homeRoleKeys: ['practice_provider'],
  actingAsUserId: 42,
}

const SAVED_MEDICAL_REFERRAL = {
  schemaVersion: 1,
  outcome: 'medicalReferral',
  reasonCode: 'conductive_finding_air_bone_gap',
  summaryNote: null,
  medicalClearanceReceived: false,
  referralRemovedReason: null,
} as const

describe('QVR-222 OQ-1: referralClearancePolicy & resultsOutcome parity', () => {
  it('pins the pre-Mark default to any_non_impersonating (Bob #2)', () => {
    expect(ACTIVE_REFERRAL_CLEARANCE_POLICY).toBe('any_non_impersonating')
  })

  it('always refuses clearance while impersonating in both policy modes', () => {
    for (const mode of ['any_non_impersonating', 'practice_provider_only'] as const) {
      expect(canActorClearOrCorrectReferral(IMPERSONATED_PROVIDER, mode)).toBe(false)
      const caps = resolveWorkspaceCapabilities(IMPERSONATED_PROVIDER, mode)
      expect(caps.canClearReferralHold).toBe(false)
      expect(caps.canRemoveReferralInError).toBe(false)
      expect(caps.canRecordReferralHold).toBe(true)
      expect(caps.canEditReferralHold).toBe(true)
      expect(caps.canMarkIntakeReviewed).toBe(true)
    }
  })

  it('distinguishes PCC vs provider cleanly under practice_provider_only while allowing both under default', () => {
    expect(canActorClearOrCorrectReferral(PROVIDER, 'any_non_impersonating')).toBe(true)
    expect(canActorClearOrCorrectReferral(PCC, 'any_non_impersonating')).toBe(true)

    expect(canActorClearOrCorrectReferral(PROVIDER, 'practice_provider_only')).toBe(true)
    expect(canActorClearOrCorrectReferral(MANAGER_AND_PROVIDER, 'practice_provider_only')).toBe(
      true,
    )
    expect(canActorClearOrCorrectReferral(PCC, 'practice_provider_only')).toBe(false)
  })

  it('enforces the exact same gate across every resultsOutcome clearance/correction path and matches capabilities', async () => {
    const clearanceCases = [
      {
        name: 'remove saved referral as entered_in_error',
        previousRaw: SAVED_MEDICAL_REFERRAL,
        nextPayload: {
          schemaVersion: 1,
          outcome: 'proceedsToRecommendation',
          reasonCode: null,
          summaryNote: null,
          medicalClearanceReceived: false,
          referralRemovedReason: 'entered_in_error',
        },
      },
      {
        name: 'remove saved referral as clearance_received',
        previousRaw: SAVED_MEDICAL_REFERRAL,
        nextPayload: {
          schemaVersion: 1,
          outcome: 'proceedsToRecommendation',
          reasonCode: null,
          summaryNote: null,
          medicalClearanceReceived: false,
          referralRemovedReason: 'clearance_received',
        },
      },
      {
        name: 'clear carried-forward prior hold via medicalClearanceReceived checkbox',
        previousRaw: null,
        nextPayload: {
          schemaVersion: 1,
          outcome: 'proceedsToRecommendation',
          reasonCode: null,
          summaryNote: null,
          medicalClearanceReceived: true,
          referralRemovedReason: null,
        },
      },
    ] as const

    const principals = [
      { label: 'provider', actor: PROVIDER },
      { label: 'pcc', actor: PCC },
      { label: 'impersonated provider', actor: IMPERSONATED_PROVIDER },
    ] as const
    const modes: readonly ReferralClearancePolicyMode[] = [
      'any_non_impersonating',
      'practice_provider_only',
    ]

    for (const mode of modes) {
      for (const { label, actor } of principals) {
        const caps = resolveWorkspaceCapabilities(actor, mode)
        for (const tc of clearanceCases) {
          const decision = await validateResultsOutcomeTransition({
            previousRaw: tc.previousRaw,
            nextPayload: tc.nextPayload,
            actor,
            clearancePolicyMode: mode,
            getHasLaterVisitTakenPlace: async () => false,
            getActivePriorHoldVisitSlug: async () => 'prior-visit-slug-1',
          })
          if (caps.canClearReferralHold) {
            expect(decision.kind, `${mode} / ${label} / ${tc.name}`).toBe('ok')
          } else {
            expect(decision, `${mode} / ${label} / ${tc.name}`).toMatchObject({
              kind: 'rejected',
              status: 403,
              code: 'REFERRAL_CLEARANCE_FORBIDDEN',
            })
          }
        }

        // Recording a medicalReferral itself is still allowed for every principal (including PCC & impersonated).
        const recordDecision = await validateResultsOutcomeTransition({
          previousRaw: null,
          nextPayload: SAVED_MEDICAL_REFERRAL,
          actor,
          clearancePolicyMode: mode,
          getHasLaterVisitTakenPlace: async () => false,
          getActivePriorHoldVisitSlug: async () => null,
        })
        expect(recordDecision.kind, `${mode} / ${label} / record referral`).toBe('ok')
      }
    }
  })
})
