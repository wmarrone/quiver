import { describe, expect, it } from 'vitest'
import { kioskActivityDue, resetKioskSessionEnded } from '../kioskSession.js'
import { signatureAttestPayloadChanged } from '../signatureAttest.js'
import { answersAfterDocumentChange, signatureSeen } from '../signatureSession.js'

describe('signature session helper', () => {
  it('clears the signature answer and leaves the box ready to sign again', () => {
    const next = answersAfterDocumentChange(
      { legal_name: 'Ada', sign: { accepted: true, typedName: 'Ada' } },
      ['sign'],
    )
    expect(next.sign).toBeUndefined()
    expect(next.legal_name).toBe('Ada')
  })

  it('builds signatureSeen from the reloaded documents', () => {
    expect(
      signatureSeen({
        sign: { treatment: { versionNumber: 2, contentHash: 'abc' } },
      }),
    ).toEqual({ treatment: { version: 2, contentHash: 'abc' } })
  })

  it('attests when the box is checked and again when the proxy description changes', () => {
    const questions = [{ id: 'sign', type: 'signature' }]
    const open = { sign: { typedName: 'Ada', accepted: false, proxy: null } }
    const signed = { sign: { typedName: 'Ada', accepted: true, proxy: null } }
    const described = {
      sign: {
        typedName: 'Ada',
        accepted: true,
        proxy: {
          relationship: 'caregiver',
          authority: 'other_legal_representative',
          authorityDescription: 'aunt',
        },
      },
    }
    expect(signatureAttestPayloadChanged(questions, {}, open)).toBe(false)
    expect(signatureAttestPayloadChanged(questions, open, signed)).toBe(true)
    expect(signatureAttestPayloadChanged(questions, signed, described)).toBe(true)
    expect(signatureAttestPayloadChanged(questions, signed, signed)).toBe(false)
  })

  it('does not ping kiosk activity on every keystroke', () => {
    resetKioskSessionEnded()
    expect(kioskActivityDue(null, 1_000)).toBe(true)
    expect(kioskActivityDue(1_000, 1_500)).toBe(false)
    expect(kioskActivityDue(1_000, 31_000)).toBe(true)
  })
})
