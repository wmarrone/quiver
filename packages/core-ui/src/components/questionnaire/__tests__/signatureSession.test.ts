import { describe, expect, it } from 'vitest'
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
})
