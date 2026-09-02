import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY } from '../orgTypes.js'
import {
  ACQUISITION_DEAL_STAGE_LABELS,
  ACQUISITION_DEAL_STAGES,
  canBeActiveInStage,
  canHostAcquisitionCrmBook,
  canInviteApex,
  canLeaveQualifiedPreLoi,
  canLeaveRofrWait,
  canProgressDdStep,
  canSetRofrDispositionNone,
  isConfidentialityOverlay,
  nextLegalStage,
  previousLegalStage,
  ROFR_EXERCISED_REASON,
  SEEDED_ACQUISITION_DD_STEPS,
} from '../acquisitionCrm.js'

describe('acquisition deal spine rules (requirements, not persistence)', () => {
  it('locks seven board columns and never names Purgatory', () => {
    expect(ACQUISITION_DEAL_STAGES).toEqual([
      'market_participant',
      'screened',
      'lead_target',
      'qualified_pre_loi',
      'rofr_wait',
      'due_diligence',
      'close',
    ])
    const labels = Object.values(ACQUISITION_DEAL_STAGE_LABELS).join(' ')
    expect(labels.toLowerCase()).not.toContain('purgatory')
    expect(ACQUISITION_DEAL_STAGES).not.toContain('purgatory')
    expect(ACQUISITION_DEAL_STAGES.some((s) => s.startsWith('dd_'))).toBe(false)
  })

  it('does not treat LOI signed or NDA as a stage value', () => {
    expect(ACQUISITION_DEAL_STAGES).not.toContain('loi_signed')
    expect(ACQUISITION_DEAL_STAGES).not.toContain('nda')
    expect(ACQUISITION_DEAL_STAGES).not.toContain('dd_1')
  })

  it('seeds only the two thin DD steps on create', () => {
    expect(SEEDED_ACQUISITION_DD_STEPS).toEqual([
      { title: 'Confirm identity / contacts', posture: 'run_now', status: 'not_started' },
      { title: 'Engage legal / accounting', posture: 'queue', status: 'queued' },
    ])
  })

  it('refuses to leave Qualified / pre-LOI until LOI signed is Yes', () => {
    const blocked = canLeaveQualifiedPreLoi({
      loiSigned: 'no',
      rofrDisposition: 'none',
    })
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.code).toBe('loi_not_signed')
  })

  it('None path after LOI signed goes to Due Diligence, never ROFR wait', () => {
    const next = canLeaveQualifiedPreLoi({
      loiSigned: 'yes',
      rofrDisposition: 'none',
    })
    expect(next).toEqual({ ok: true, value: 'due_diligence' })
  })

  it('Unknown disposition after LOI signed goes to ROFR wait, even with zero children', () => {
    const next = nextLegalStage({
      currentStage: 'qualified_pre_loi',
      loiSigned: 'yes',
      rofrDisposition: 'unknown',
      children: [],
    })
    expect(next).toEqual({ ok: true, value: 'rofr_wait' })
    expect(canLeaveRofrWait({ disposition: 'unknown', children: [] }).ok).toBe(false)
  })

  it('empty children never equal None; None is only the explicit zero-child control', () => {
    expect(canSetRofrDispositionNone(0)).toBe(true)
    expect(canSetRofrDispositionNone(1)).toBe(false)
    expect(canLeaveRofrWait({ disposition: 'unknown', children: [] }).ok).toBe(false)
    expect(canLeaveRofrWait({ disposition: 'present', children: [] }).ok).toBe(false)
    expect(canLeaveRofrWait({ disposition: 'none', children: [] }).ok).toBe(true)
    expect(canLeaveRofrWait({ disposition: 'none', children: [{ status: 'waived' }] }).ok).toBe(
      false,
    )
  })

  it('Present leaves ROFR wait only when every child is Waived', () => {
    const two = [{ status: 'waived' as const }, { status: 'window_running' as const }]
    expect(canLeaveRofrWait({ disposition: 'present', children: two }).ok).toBe(false)
    expect(
      canLeaveRofrWait({
        disposition: 'present',
        children: [{ status: 'waived' }, { status: 'waived' }],
      }).ok,
    ).toBe(true)
    expect(
      canLeaveRofrWait({
        disposition: 'present',
        children: [{ status: 'relapsed' }],
      }).ok,
    ).toBe(false)
  })

  it('Relapsed stays blocking until staff sets Notice due again (no auto-clear)', () => {
    const relapsed = canLeaveRofrWait({
      disposition: 'present',
      children: [{ status: 'relapsed' }],
    })
    expect(relapsed.ok).toBe(false)
    if (!relapsed.ok) expect(relapsed.code).toBe('rofr_blocking')
    expect(
      canLeaveRofrWait({
        disposition: 'present',
        children: [{ status: 'notice_due' }],
      }).ok,
    ).toBe(false)
  })

  it('Exercised ROFR cannot coexist with Active + Due Diligence or Close', () => {
    const children = [{ status: 'exercised' as const }]
    expect(canBeActiveInStage({ status: 'active', stage: 'due_diligence', children }).ok).toBe(
      false,
    )
    expect(canBeActiveInStage({ status: 'active', stage: 'close', children }).ok).toBe(false)
    expect(canBeActiveInStage({ status: 'active', stage: 'rofr_wait', children }).ok).toBe(true)
    expect(canBeActiveInStage({ status: 'passed_dead', stage: 'due_diligence', children }).ok).toBe(
      true,
    )
    expect(ROFR_EXERCISED_REASON).toBe('ROFR exercised')
  })

  it('run-now DD may go in-progress or done before the DD column; queued cannot', () => {
    expect(
      canProgressDdStep({
        dealStage: 'market_participant',
        posture: 'run_now',
        toStatus: 'done',
      }).ok,
    ).toBe(true)
    expect(
      canProgressDdStep({
        dealStage: 'rofr_wait',
        posture: 'run_now',
        toStatus: 'in_progress',
      }).ok,
    ).toBe(true)
    expect(
      canProgressDdStep({
        dealStage: 'rofr_wait',
        posture: 'run_now',
        toStatus: 'done',
      }).ok,
    ).toBe(true)
    expect(
      canProgressDdStep({
        dealStage: 'rofr_wait',
        posture: 'queue',
        toStatus: 'in_progress',
      }).ok,
    ).toBe(false)
    expect(
      canProgressDdStep({
        dealStage: 'rofr_wait',
        posture: 'queue',
        toStatus: 'done',
      }).ok,
    ).toBe(false)
    expect(
      canProgressDdStep({
        dealStage: 'due_diligence',
        posture: 'queue',
        toStatus: 'in_progress',
      }).ok,
    ).toBe(true)
    expect(
      canProgressDdStep({
        dealStage: 'due_diligence',
        posture: 'queue',
        toStatus: 'done',
      }).ok,
    ).toBe(true)
  })

  it('On Hold does not change the next-column rule (status is not a stage)', () => {
    const next = nextLegalStage({
      currentStage: 'screened',
      loiSigned: 'no',
      rofrDisposition: 'unknown',
      children: [],
    })
    expect(next).toEqual({ ok: true, value: 'lead_target' })
  })

  it('hosts the book on a Network or Investor only — not Practice Group, Practice, Support, or Platform', () => {
    const network = ORG_TYPE_BY_KEY.get('network')!.code
    const investor = ORG_TYPE_BY_KEY.get('investor')!.code
    expect(canHostAcquisitionCrmBook({ orgType: network, isPracticeGroup: false })).toBe(true)
    expect(canHostAcquisitionCrmBook({ orgType: investor, isPracticeGroup: false })).toBe(true)
    expect(canHostAcquisitionCrmBook({ orgType: network, isPracticeGroup: true })).toBe(false)
    expect(
      canHostAcquisitionCrmBook({
        orgType: ORG_TYPE_BY_KEY.get('aud_practice')!.code,
        isPracticeGroup: false,
      }),
    ).toBe(false)
    expect(
      canHostAcquisitionCrmBook({
        orgType: ORG_TYPE_BY_KEY.get('support_service')!.code,
        isPracticeGroup: false,
      }),
    ).toBe(false)
    expect(
      canHostAcquisitionCrmBook({
        orgType: ORG_TYPE_BY_KEY.get('platform')!.code,
        isPracticeGroup: false,
      }),
    ).toBe(false)
  })

  it('refuses Apex invite at Market Participant and Screened; allows Lead / Target onward', () => {
    expect(canInviteApex('market_participant').ok).toBe(false)
    expect(canInviteApex('screened').ok).toBe(false)
    expect(canInviteApex('lead_target').ok).toBe(true)
    expect(canInviteApex('close').ok).toBe(true)
  })

  it('Confidentiality only when asking or waiting — not every unsigned deal', () => {
    expect(
      isConfidentialityOverlay({
        ndaCoverage: 'none',
        ndaSigned: 'no',
        ndaRequesting: false,
      }),
    ).toBe(false)
    expect(
      isConfidentialityOverlay({
        ndaCoverage: 'none',
        ndaSigned: 'no',
        ndaRequesting: true,
      }),
    ).toBe(true)
    expect(
      isConfidentialityOverlay({
        ndaCoverage: 'deal',
        ndaSigned: 'no',
        ndaRequesting: false,
      }),
    ).toBe(true)
    expect(
      isConfidentialityOverlay({
        ndaCoverage: 'deal',
        ndaSigned: 'yes',
        ndaRequesting: false,
      }),
    ).toBe(false)
  })

  it('entering Close is a stage move and does not imply status Closed', () => {
    const next = nextLegalStage({
      currentStage: 'due_diligence',
      loiSigned: 'yes',
      rofrDisposition: 'none',
      children: [],
    })
    expect(next).toEqual({ ok: true, value: 'close' })
    expect(next.ok ? next.value : '').not.toBe('closed')
    expect(ACQUISITION_DEAL_STAGES.includes('closed' as never)).toBe(false)
  })

  it('None-path move-back from Due Diligence skips ROFR wait', () => {
    expect(previousLegalStage({ currentStage: 'due_diligence', rofrDisposition: 'none' })).toEqual({
      ok: true,
      value: 'qualified_pre_loi',
    })
    expect(
      previousLegalStage({ currentStage: 'due_diligence', rofrDisposition: 'present' }),
    ).toEqual({ ok: true, value: 'rofr_wait' })
  })
})
