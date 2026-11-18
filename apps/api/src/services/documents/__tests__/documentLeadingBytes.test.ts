import { describe, expect, it } from 'vitest'
import { leadingBytesMatch } from '../documentLeadingBytes'

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0x00])
const OLE = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04])

describe('leading bytes', () => {
  it('QVR-167-AC14 matches each of the five declared types', () => {
    expect(leadingBytesMatch('application/pdf', PDF)).toBe(true)
    expect(leadingBytesMatch('image/png', PNG)).toBe(true)
    expect(leadingBytesMatch('image/jpeg', JPEG)).toBe(true)
    expect(leadingBytesMatch('application/msword', OLE)).toBe(true)
    expect(
      leadingBytesMatch(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ZIP,
      ),
    ).toBe(true)
    expect(leadingBytesMatch('application/pdf', ZIP)).toBe(false)
    expect(leadingBytesMatch('image/png', PDF)).toBe(false)
  })
})
