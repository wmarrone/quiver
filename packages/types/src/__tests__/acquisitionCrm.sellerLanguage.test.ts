import { describe, expect, it } from 'vitest'
import {
  ACQUISITION_DEAL_STAGES,
  ACQUISITION_SELLER_FORBIDDEN_TERMS,
  ACQUISITION_SELLER_PHASE_TITLES,
  sellerContainsForbiddenTerm,
  sellerSurfaceForDeal,
  type AcquisitionDealStage,
} from '../acquisitionCrm.js'

function flattenChrome(stage: AcquisitionDealStage): string {
  const chrome = sellerSurfaceForDeal({
    stage,
    ndaCoverage: 'deal',
    ndaSigned: 'no',
  })
  return [
    chrome.phase,
    chrome.title,
    chrome.whereYouAre,
    chrome.whatsOnYou,
    chrome.whatArrowIsDoing,
    chrome.whatsNext,
    chrome.alreadyDone,
    chrome.waitKind,
    chrome.askKind,
  ].join('\n')
}

describe('seller language (Apex never sees our stage names)', () => {
  it('never emits a forbidden term or internal stage key for any stage', () => {
    for (const stage of ACQUISITION_DEAL_STAGES) {
      const text = flattenChrome(stage)
      const hit = sellerContainsForbiddenTerm(text)
      expect(hit, `stage ${stage} leaked “${hit}”`).toBeNull()
    }
  })

  it('maps early columns to a wait screen, not Market Participant / Screened', () => {
    const early = sellerSurfaceForDeal({
      stage: 'market_participant',
      ndaCoverage: 'none',
      ndaSigned: 'no',
    })
    expect(early.phase).toBe('reviewing')
    expect(early.waitKind).toBe('reviewing')
    expect(early.title).toBe('Arrow is reviewing')
    expect(early.askKind).toBe('none')
  })

  it('uses Getting acquainted / Confidentiality before LOI, never Qualified / pre-LOI', () => {
    const open = sellerSurfaceForDeal({
      stage: 'qualified_pre_loi',
      ndaCoverage: 'none',
      ndaSigned: 'no',
    })
    expect(open.phase).toBe('getting_acquainted')
    expect(open.askKind).toBe('name_contact')

    const nda = sellerSurfaceForDeal({
      stage: 'lead_target',
      ndaCoverage: 'broker_umbrella',
      ndaSigned: 'no',
    })
    expect(nda.phase).toBe('confidentiality')
    expect(nda.title).toBe('Confidentiality')
  })

  it('uses Letter of intent with wait chrome in ROFR wait, never Purgatory or ROFR wait', () => {
    const wait = sellerSurfaceForDeal({
      stage: 'rofr_wait',
      ndaCoverage: 'deal',
      ndaSigned: 'yes',
    })
    expect(wait.phase).toBe('letter_of_intent')
    expect(wait.waitKind).toBe('waiting_period')
    expect(wait.whatArrowIsDoing).toBe('Arrow is in a required waiting period.')
    expect(wait.title.toLowerCase()).not.toContain('purgatory')
    expect(wait.title.toLowerCase()).not.toContain('rofr')
  })

  it('uses About your practice and Closing, never DD-1 or Close burst language', () => {
    expect(
      sellerSurfaceForDeal({
        stage: 'due_diligence',
        ndaCoverage: 'deal',
        ndaSigned: 'yes',
      }).title,
    ).toBe('About your practice')
    expect(
      sellerSurfaceForDeal({
        stage: 'close',
        ndaCoverage: 'deal',
        ndaSigned: 'yes',
      }).title,
    ).toBe('Closing')
  })

  it('does not treat Closing as the internal close stage key', () => {
    expect(sellerContainsForbiddenTerm('Closing')).toBeNull()
    expect(sellerContainsForbiddenTerm('due_diligence')).toBe('due_diligence')
  })

  it('seller phase titles themselves contain none of the forbidden terms', () => {
    for (const title of Object.values(ACQUISITION_SELLER_PHASE_TITLES)) {
      for (const term of ACQUISITION_SELLER_FORBIDDEN_TERMS) {
        expect(title.toLowerCase()).not.toContain(term.toLowerCase())
      }
    }
  })
})
