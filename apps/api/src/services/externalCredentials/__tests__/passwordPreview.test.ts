import { describe, expect, it } from 'vitest'
import {
  PASSWORD_PREVIEW_ELLIPSIS,
  PASSWORD_PREVIEW_FULL_MASK,
  previewPassword,
} from '../passwordPreview'

describe('previewPassword', () => {
  it('fully masks passwords shorter than 6 (boundary 5)', () => {
    expect(previewPassword('abcde')).toBe(PASSWORD_PREVIEW_FULL_MASK)
    expect(previewPassword('')).toBe(PASSWORD_PREVIEW_FULL_MASK)
  })

  it('uses …last2 for length 6–8 (boundaries 6 and 8)', () => {
    expect(previewPassword('abcdef')).toBe(`${PASSWORD_PREVIEW_ELLIPSIS}ef`)
    expect(previewPassword('abcdefgh')).toBe(`${PASSWORD_PREVIEW_ELLIPSIS}gh`)
  })

  it('uses first2…last2 for length 9–11 (boundaries 9 and 11)', () => {
    expect(previewPassword('abcdefghi')).toBe(`ab${PASSWORD_PREVIEW_ELLIPSIS}hi`)
    expect(previewPassword('abcdefghijk')).toBe(`ab${PASSWORD_PREVIEW_ELLIPSIS}jk`)
  })

  it('uses first3…last3 for length 12–15 (boundaries 12 and 15)', () => {
    expect(previewPassword('abcdefghijkl')).toBe(`abc${PASSWORD_PREVIEW_ELLIPSIS}jkl`)
    expect(previewPassword('abcdefghijklmno')).toBe(`abc${PASSWORD_PREVIEW_ELLIPSIS}mno`)
  })

  it('uses first4…last4 for length >= 16 (boundary 16)', () => {
    expect(previewPassword('abcdefghijklmnop')).toBe(`abcd${PASSWORD_PREVIEW_ELLIPSIS}mnop`)
    expect(previewPassword('abcdefghijklmnopqrst')).toBe(`abcd${PASSWORD_PREVIEW_ELLIPSIS}qrst`)
  })
})
