/**
 * Acquisition CRM (FEAT-36 increment 001) — deal spine vocabulary and rules.
 *
 * Internal stage names stay here. Apex/seller copy is produced only by
 * {@link sellerSurfaceForDeal}. Do not reuse stage keys in seller URLs or titles.
 */

import { ORG_TYPE_BY_CODE } from './orgTypes.js'

export const ACQUISITION_CRM_FEATURE_KEY = 'acquisition.crm' as const

/**
 * The deal book lives on a Network (not a Practice Group) or an Investor.
 * Not Platform, Support Service, Practice, or Practice Group.
 */
export function canHostAcquisitionCrmBook(input: {
  orgType: number
  isPracticeGroup: boolean
}): boolean {
  if (input.isPracticeGroup) return false
  const key = ORG_TYPE_BY_CODE.get(input.orgType)?.key
  return key === 'network' || key === 'investor'
}

/** Board columns, locked order. Not status. Never expose these strings on Apex. */
export const ACQUISITION_DEAL_STAGES = [
  'market_participant',
  'screened',
  'lead_target',
  'qualified_pre_loi',
  'rofr_wait',
  'due_diligence',
  'close',
] as const
export type AcquisitionDealStage = (typeof ACQUISITION_DEAL_STAGES)[number]

export const ACQUISITION_DEAL_STAGE_LABELS: Record<AcquisitionDealStage, string> = {
  market_participant: 'Market Participant',
  screened: 'Screened',
  lead_target: 'Lead / Target',
  qualified_pre_loi: 'Qualified / pre-LOI',
  rofr_wait: 'ROFR wait',
  due_diligence: 'Due Diligence',
  close: 'Close',
}

/** Card/deal lifecycle. Independent of the board column. */
export const ACQUISITION_DEAL_STATUSES = ['active', 'on_hold', 'passed_dead', 'closed'] as const
export type AcquisitionDealStatus = (typeof ACQUISITION_DEAL_STATUSES)[number]

export const ACQUISITION_DEAL_STATUS_LABELS: Record<AcquisitionDealStatus, string> = {
  active: 'Active',
  on_hold: 'On Hold',
  passed_dead: 'Passed-Dead',
  closed: 'Closed',
}

export const ACQUISITION_INITIATION_TAGS = ['they_initiated', 'we_initiated'] as const
export type AcquisitionInitiationTag = (typeof ACQUISITION_INITIATION_TAGS)[number]

export const ACQUISITION_INITIATION_LABELS: Record<AcquisitionInitiationTag, string> = {
  they_initiated: 'Lead (they initiated)',
  we_initiated: 'Target (we initiated)',
}

export const ACQUISITION_TRI_STATES = ['yes', 'no', 'unknown'] as const
export type AcquisitionTriState = (typeof ACQUISITION_TRI_STATES)[number]

export const ACQUISITION_YES_NO = ['yes', 'no'] as const
export type AcquisitionYesNo = (typeof ACQUISITION_YES_NO)[number]

export const ACQUISITION_NDA_COVERAGES = ['none', 'deal', 'broker_umbrella'] as const
export type AcquisitionNdaCoverage = (typeof ACQUISITION_NDA_COVERAGES)[number]

export const ACQUISITION_NDA_COVERAGE_LABELS: Record<AcquisitionNdaCoverage, string> = {
  none: 'None',
  deal: 'Deal NDA',
  broker_umbrella: 'Broker umbrella',
}

export const ACQUISITION_ROFR_DISPOSITIONS = ['unknown', 'none', 'present'] as const
export type AcquisitionRofrDisposition = (typeof ACQUISITION_ROFR_DISPOSITIONS)[number]

export const ACQUISITION_ROFR_DISPOSITION_LABELS: Record<AcquisitionRofrDisposition, string> = {
  unknown: 'Unknown',
  none: 'None',
  present: 'Present',
}

export const ACQUISITION_ROFR_TRIGGERS = ['supply', 'loan', 'both', 'other'] as const
export type AcquisitionRofrTrigger = (typeof ACQUISITION_ROFR_TRIGGERS)[number]

export const ACQUISITION_ROFR_TRIGGER_LABELS: Record<AcquisitionRofrTrigger, string> = {
  supply: 'Supply',
  loan: 'Loan',
  both: 'Both',
  other: 'Other',
}

export const ACQUISITION_ROFR_CHILD_STATUSES = [
  'unknown',
  'notice_due',
  'window_running',
  'waived',
  'exercised',
  'relapsed',
] as const
export type AcquisitionRofrChildStatus = (typeof ACQUISITION_ROFR_CHILD_STATUSES)[number]

export const ACQUISITION_ROFR_CHILD_STATUS_LABELS: Record<AcquisitionRofrChildStatus, string> = {
  unknown: 'Unknown',
  notice_due: 'Notice due',
  window_running: 'Window running',
  waived: 'Waived',
  exercised: 'Exercised',
  relapsed: 'Relapsed',
}

export const ACQUISITION_ROFR_BLOCKING_STATUSES: readonly AcquisitionRofrChildStatus[] = [
  'unknown',
  'notice_due',
  'window_running',
  'relapsed',
]

export const ACQUISITION_ROFR_CLEAR_STATUSES: readonly AcquisitionRofrChildStatus[] = ['waived']

export const ACQUISITION_ROFR_TERMINAL_STATUSES: readonly AcquisitionRofrChildStatus[] = [
  'exercised',
]

export const ACQUISITION_DD_POSTURES = ['run_now', 'queue'] as const
export type AcquisitionDdPosture = (typeof ACQUISITION_DD_POSTURES)[number]

export const ACQUISITION_DD_POSTURE_LABELS: Record<AcquisitionDdPosture, string> = {
  run_now: 'Run now',
  queue: 'Queue',
}

export const ACQUISITION_DD_STEP_STATUSES = [
  'not_started',
  'in_progress',
  'queued',
  'done',
] as const
export type AcquisitionDdStepStatus = (typeof ACQUISITION_DD_STEP_STATUSES)[number]

export const ACQUISITION_DD_STEP_STATUS_LABELS: Record<AcquisitionDdStepStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  queued: 'Queued',
  done: 'Done',
}

export const SEEDED_ACQUISITION_DD_STEPS: readonly {
  title: string
  posture: AcquisitionDdPosture
  status: AcquisitionDdStepStatus
}[] = [
  { title: 'Confirm identity / contacts', posture: 'run_now', status: 'not_started' },
  { title: 'Engage legal / accounting', posture: 'queue', status: 'queued' },
] as const

export const ROFR_EXERCISED_REASON = 'ROFR exercised'

/** Seller-facing process phases. Never equal to internal stage keys. */
export const ACQUISITION_SELLER_PHASES = [
  'reviewing',
  'getting_acquainted',
  'confidentiality',
  'letter_of_intent',
  'about_your_practice',
  'closing',
] as const
export type AcquisitionSellerPhase = (typeof ACQUISITION_SELLER_PHASES)[number]

export const ACQUISITION_SELLER_PHASE_TITLES: Record<AcquisitionSellerPhase, string> = {
  reviewing: 'Arrow is reviewing',
  getting_acquainted: 'Getting acquainted',
  confidentiality: 'Confidentiality',
  letter_of_intent: 'Letter of intent',
  about_your_practice: 'About your practice',
  closing: 'Closing',
}

/** Words that must never appear in Apex copy, seller URLs, or page titles. */
export const ACQUISITION_SELLER_FORBIDDEN_TERMS = [
  'Market Participant',
  'Screened',
  'Qualified Prospect',
  'Qualified / pre-LOI',
  'ROFR wait',
  'Purgatory',
  'purgatory',
  'DD-1',
  'DD-2',
  'DD-3',
  'DD-4',
  'manufacturer ROFR',
  'deal value',
  'VCP',
  'pro forma',
] as const

export type AcquisitionRuleFailure = {
  ok: false
  code: string
  message: string
}

export type AcquisitionRuleSuccess<T = true> = {
  ok: true
  value: T
}

export type AcquisitionRuleResult<T = true> = AcquisitionRuleSuccess<T> | AcquisitionRuleFailure

export function isAcquisitionDealStage(v: string): v is AcquisitionDealStage {
  return (ACQUISITION_DEAL_STAGES as readonly string[]).includes(v)
}

export function isAcquisitionDealStatus(v: string): v is AcquisitionDealStatus {
  return (ACQUISITION_DEAL_STATUSES as readonly string[]).includes(v)
}

export function isRofrChildBlocking(status: AcquisitionRofrChildStatus): boolean {
  return (ACQUISITION_ROFR_BLOCKING_STATUSES as readonly string[]).includes(status)
}

export function isRofrChildClear(status: AcquisitionRofrChildStatus): boolean {
  return (ACQUISITION_ROFR_CLEAR_STATUSES as readonly string[]).includes(status)
}

export function isRofrChildExercised(status: AcquisitionRofrChildStatus): boolean {
  return (ACQUISITION_ROFR_TERMINAL_STATUSES as readonly string[]).includes(status)
}

export function stageIndex(stage: AcquisitionDealStage): number {
  return ACQUISITION_DEAL_STAGES.indexOf(stage)
}

export function hasExercisedRofr(
  children: readonly { status: AcquisitionRofrChildStatus }[],
): boolean {
  return children.some((c) => isRofrChildExercised(c.status))
}

/** Active is forbidden in Due Diligence or Close when any ROFR child is Exercised. */
export function exercisedRofrBlocksActiveIn(stage: AcquisitionDealStage): boolean {
  return stage === 'due_diligence' || stage === 'close'
}

export function canSetRofrDispositionNone(childCount: number): boolean {
  return childCount === 0
}

/**
 * Empty children never mean None. Present with zero children is also not clear:
 * staff must add rows or switch to the explicit None control.
 */
export function canLeaveRofrWait(input: {
  disposition: AcquisitionRofrDisposition
  children: readonly { status: AcquisitionRofrChildStatus }[]
}): AcquisitionRuleResult {
  if (input.disposition === 'unknown') {
    return {
      ok: false,
      code: 'rofr_disposition_unknown',
      message:
        'ROFR disposition is still Unknown. Check for ROFRs or mark “No ROFRs on this deal.”',
    }
  }
  if (input.disposition === 'none') {
    if (input.children.length > 0) {
      return {
        ok: false,
        code: 'rofr_none_with_children',
        message: 'Disposition None cannot be used while ROFR rows exist.',
      }
    }
    return { ok: true, value: true }
  }
  if (input.children.length === 0) {
    return {
      ok: false,
      code: 'rofr_present_empty',
      message: 'Disposition Present with no ROFR rows cannot leave ROFR wait.',
    }
  }
  if (input.children.some((c) => isRofrChildExercised(c.status))) {
    return {
      ok: false,
      code: 'rofr_exercised',
      message: 'An exercised ROFR ends the deal. It cannot advance to Due Diligence.',
    }
  }
  const blocking = input.children.filter((c) => isRofrChildBlocking(c.status))
  if (blocking.length > 0) {
    return {
      ok: false,
      code: 'rofr_blocking',
      message: `${blocking.length} ROFR ${blocking.length === 1 ? 'row is' : 'rows are'} still blocking.`,
    }
  }
  if (!input.children.every((c) => isRofrChildClear(c.status))) {
    return {
      ok: false,
      code: 'rofr_not_clear',
      message: 'Every ROFR row must be Waived before leaving ROFR wait.',
    }
  }
  return { ok: true, value: true }
}

export function canLeaveQualifiedPreLoi(input: {
  loiSigned: AcquisitionYesNo
  rofrDisposition: AcquisitionRofrDisposition
}): AcquisitionRuleResult<AcquisitionDealStage> {
  if (input.loiSigned !== 'yes') {
    return {
      ok: false,
      code: 'loi_not_signed',
      message: 'Staff cannot leave Qualified / pre-LOI until LOI signed is Yes.',
    }
  }
  if (input.rofrDisposition === 'none') {
    return { ok: true, value: 'due_diligence' }
  }
  return { ok: true, value: 'rofr_wait' }
}

export function nextLegalStage(input: {
  currentStage: AcquisitionDealStage
  loiSigned: AcquisitionYesNo
  rofrDisposition: AcquisitionRofrDisposition
  children: readonly { status: AcquisitionRofrChildStatus }[]
}): AcquisitionRuleResult<AcquisitionDealStage> {
  switch (input.currentStage) {
    case 'market_participant':
      return { ok: true, value: 'screened' }
    case 'screened':
      return { ok: true, value: 'lead_target' }
    case 'lead_target':
      return { ok: true, value: 'qualified_pre_loi' }
    case 'qualified_pre_loi':
      return canLeaveQualifiedPreLoi({
        loiSigned: input.loiSigned,
        rofrDisposition: input.rofrDisposition,
      })
    case 'rofr_wait': {
      const leave = canLeaveRofrWait({
        disposition: input.rofrDisposition,
        children: input.children,
      })
      if (!leave.ok) return leave
      return { ok: true, value: 'due_diligence' }
    }
    case 'due_diligence':
      return { ok: true, value: 'close' }
    case 'close':
      return { ok: false, code: 'already_close', message: 'Deal is already in Close.' }
  }
}

/**
 * Move-back uses the locked column order. Disposition None never lands in ROFR wait
 * (the card never sits there on the None path).
 */
export function previousLegalStage(input: {
  currentStage: AcquisitionDealStage
  rofrDisposition: AcquisitionRofrDisposition
}): AcquisitionRuleResult<AcquisitionDealStage> {
  switch (input.currentStage) {
    case 'market_participant':
      return { ok: false, code: 'already_first', message: 'Deal is already in Market Participant.' }
    case 'screened':
      return { ok: true, value: 'market_participant' }
    case 'lead_target':
      return { ok: true, value: 'screened' }
    case 'qualified_pre_loi':
      return { ok: true, value: 'lead_target' }
    case 'rofr_wait':
      return { ok: true, value: 'qualified_pre_loi' }
    case 'due_diligence':
      return {
        ok: true,
        value: input.rofrDisposition === 'none' ? 'qualified_pre_loi' : 'rofr_wait',
      }
    case 'close':
      return { ok: true, value: 'due_diligence' }
  }
}

export function canBeActiveInStage(input: {
  status: AcquisitionDealStatus
  stage: AcquisitionDealStage
  children: readonly { status: AcquisitionRofrChildStatus }[]
}): AcquisitionRuleResult {
  if (input.status !== 'active') return { ok: true, value: true }
  if (hasExercisedRofr(input.children) && exercisedRofrBlocksActiveIn(input.stage)) {
    return {
      ok: false,
      code: 'exercised_rofr_active',
      message: 'An exercised ROFR cannot coexist with Active status in Due Diligence or Close.',
    }
  }
  return { ok: true, value: true }
}

/** Invite from Lead / Target onward. Market Participant and Screened refuse. */
export function canInviteApex(stage: AcquisitionDealStage): AcquisitionRuleResult {
  if (stage === 'market_participant' || stage === 'screened') {
    return {
      ok: false,
      code: 'invite_too_early',
      message:
        'Invite the seller from Lead / Target onward. Market Participant and Screened refuse.',
    }
  }
  return { ok: true, value: true }
}

/**
 * Confidentiality overlays Getting acquainted only while we are asking or waiting:
 * covering NDA (Deal or Broker umbrella) and not signed, or coverage None and staff
 * marked requesting NDA. Coverage None and not requesting stays Getting acquainted.
 */
export function isConfidentialityOverlay(input: {
  ndaCoverage: AcquisitionNdaCoverage
  ndaSigned: AcquisitionYesNo
  ndaRequesting: boolean
}): boolean {
  const coveringUnsigned =
    (input.ndaCoverage === 'deal' || input.ndaCoverage === 'broker_umbrella') &&
    input.ndaSigned !== 'yes'
  const noneRequesting = input.ndaCoverage === 'none' && input.ndaRequesting === true
  return coveringUnsigned || noneRequesting
}

export function canProgressDdStep(input: {
  dealStage: AcquisitionDealStage
  posture: AcquisitionDdPosture
  toStatus: AcquisitionDdStepStatus
}): AcquisitionRuleResult {
  if (
    input.posture === 'queue' &&
    (input.toStatus === 'in_progress' || input.toStatus === 'done')
  ) {
    if (input.dealStage !== 'due_diligence') {
      return {
        ok: false,
        code: 'queued_dd_locked',
        message:
          'A queued DD step cannot go in-progress or done until the deal is in Due Diligence.',
      }
    }
  }
  return { ok: true, value: true }
}

export type AcquisitionSellerChrome = {
  phase: AcquisitionSellerPhase
  title: string
  whereYouAre: string
  whatsOnYou: string
  whatArrowIsDoing: string
  whatsNext: string
  alreadyDone: string
  waitKind: 'none' | 'reviewing' | 'waiting_period'
  askKind: 'none' | 'name_contact'
}

function chrome(
  phase: AcquisitionSellerPhase,
  rest: Omit<AcquisitionSellerChrome, 'phase' | 'title'>,
): AcquisitionSellerChrome {
  return { phase, title: ACQUISITION_SELLER_PHASE_TITLES[phase], ...rest }
}

/**
 * Seller process map. Internal stage names and “Purgatory” never appear here.
 * Confidentiality overlays Getting acquainted only while asking or waiting — see
 * {@link isConfidentialityOverlay}.
 */
export function sellerSurfaceForDeal(input: {
  stage: AcquisitionDealStage
  ndaCoverage: AcquisitionNdaCoverage
  ndaSigned: AcquisitionYesNo
  ndaRequesting: boolean
}): AcquisitionSellerChrome {
  if (input.stage === 'market_participant' || input.stage === 'screened') {
    return chrome('reviewing', {
      whereYouAre: 'Arrow has your practice on the desk and is reviewing it.',
      whatsOnYou: 'Nothing right now. We will reach out when we need something from you.',
      whatArrowIsDoing: 'Arrow is reviewing.',
      whatsNext:
        'If this is a fit, Arrow will ask you to confirm the practice name and a primary contact.',
      alreadyDone: 'You opened this link.',
      waitKind: 'reviewing',
      askKind: 'none',
    })
  }

  if (
    (input.stage === 'lead_target' || input.stage === 'qualified_pre_loi') &&
    isConfidentialityOverlay(input)
  ) {
    return chrome('confidentiality', {
      whereYouAre: 'We are putting a confidentiality understanding in place before going further.',
      whatsOnYou: 'Confirm the practice name and primary contact if you have not already.',
      whatArrowIsDoing: 'Arrow is arranging confidentiality coverage.',
      whatsNext: 'After confidentiality is in place, Arrow will discuss a letter of intent.',
      alreadyDone: 'You are in the conversation with Arrow.',
      waitKind: 'none',
      askKind: 'name_contact',
    })
  }

  if (input.stage === 'lead_target' || input.stage === 'qualified_pre_loi') {
    return chrome('getting_acquainted', {
      whereYouAre: 'Arrow is getting acquainted with your practice.',
      whatsOnYou: 'Confirm the practice name and the primary contact we should work with.',
      whatArrowIsDoing: 'Arrow is learning about the practice and whether this is a fit.',
      whatsNext: 'Arrow will tell you what happens after this introduction.',
      alreadyDone: 'You opened this link.',
      waitKind: 'none',
      askKind: 'name_contact',
    })
  }

  if (input.stage === 'rofr_wait') {
    return chrome('letter_of_intent', {
      whereYouAre: 'A letter of intent is in place. Arrow is in a required waiting period.',
      whatsOnYou:
        'Nothing on the waiting period. You can still confirm the practice name and contact.',
      whatArrowIsDoing: 'Arrow is in a required waiting period.',
      whatsNext:
        'When the waiting period is complete, Arrow will begin learning about the practice in more depth.',
      alreadyDone: 'A letter of intent is in place.',
      waitKind: 'waiting_period',
      askKind: 'name_contact',
    })
  }

  if (input.stage === 'due_diligence') {
    return chrome('about_your_practice', {
      whereYouAre: 'Arrow is learning about your practice in more depth.',
      whatsOnYou: 'Confirm the practice name and primary contact if anything has changed.',
      whatArrowIsDoing: 'Arrow is reviewing information about the practice.',
      whatsNext: 'Arrow will tell you when it is time to talk about closing.',
      alreadyDone: 'You are working with Arrow on this process.',
      waitKind: 'none',
      askKind: 'name_contact',
    })
  }

  return chrome('closing', {
    whereYouAre: 'This process is in closing.',
    whatsOnYou: 'Arrow will tell you if anything is still needed from you.',
    whatArrowIsDoing: 'Arrow is working through closing.',
    whatsNext: 'Arrow will confirm when closing is complete.',
    alreadyDone: 'You have come through the earlier steps with Arrow.',
    waitKind: 'none',
    askKind: 'name_contact',
  })
}

export function sellerContainsForbiddenTerm(text: string): string | null {
  const lower = text.toLowerCase()
  for (const term of ACQUISITION_SELLER_FORBIDDEN_TERMS) {
    if (lower.includes(term.toLowerCase())) return term
  }
  for (const stage of ACQUISITION_DEAL_STAGES) {
    // Snake-case keys only; do not treat “Closing” as the internal `close` key.
    const re = new RegExp(`(^|[^A-Za-z])${stage}([^A-Za-z]|$)`)
    if (re.test(text)) return stage
  }
  return null
}

export const ACQUISITION_SELLER_FORBIDDEN_PATCH_KEYS = [
  'stage',
  'status',
  'rofrDisposition',
  'rofrs',
  'ddSteps',
  'notes',
  'ndaCoverage',
  'ndaSigned',
  'ndaSignedOn',
  'ndaRequesting',
  'loiSigned',
  'loiSignedOn',
  'revisit',
  'passedDeadReason',
] as const
