import { describe, expect, it, vi } from 'vitest'
import { runDocumentPresignSmoke } from '../documentPresignSmoke'
import type { DocumentStorageService } from '../DocumentStorageService'

const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])

function storage(): DocumentStorageService {
  return {
    presignPost: vi.fn(async (key: string, contentType: string, byteSize: number) => ({
      url: `https://example.invalid/${key}`,
      fields: { key, 'Content-Type': contentType, 'content-length-range': String(byteSize) },
    })),
    presignGet: vi.fn(async (key: string) => `https://example.invalid/get/${key}`),
    headObject: vi.fn(async (key: string) => ({
      exists: true,
      contentLength: key.endsWith('png') ? PNG.byteLength : PDF.byteLength,
      contentType: key.endsWith('png') ? 'image/png' : 'application/pdf',
      versionId: 'ver-pinned',
      etag: '"e"',
    })),
  } as unknown as DocumentStorageService
}

describe('document presign smoke', () => {
  it('QVR-167-AC5 fails when a fetched file differs by any byte', async () => {
    const s3 = storage()
    const code = await runDocumentPresignSmoke(
      s3,
      async (_url, _fields, bytes, contentType) => {
        if (contentType === 'application/pdf' && bytes.byteLength !== PDF.byteLength) return 400
        if (contentType === 'image/png' && bytes.byteLength !== PNG.byteLength) return 400
        return 204
      },
      async (url) => ({
        status: 200,
        bytes: url.includes('png') ? PNG : Uint8Array.from([...PDF, 1]),
      }),
      'org/smoke',
    )
    expect(code).toBe(1)
    expect(s3.presignPost).toHaveBeenCalledWith('org/smoke', 'application/pdf', PDF.byteLength)
    expect(s3.presignGet).toHaveBeenCalledWith(
      'org/smoke',
      'pdf.bin',
      expect.objectContaining({ versionId: 'ver-pinned', disposition: 'attachment' }),
    )
  })

  it('QVR-167-AC5 fails when only the PNG differs by one byte', async () => {
    const code = await runDocumentPresignSmoke(
      storage(),
      // S3 stand-in that enforces the exact length, so the oversize and wrong-type
      // probes are rejected and only the PNG byte comparison can fail the run.
      async (_url, _fields, bytes, contentType) => {
        if (contentType === 'application/pdf' && bytes.byteLength !== PDF.byteLength) return 400
        if (contentType === 'image/png' && bytes.byteLength !== PNG.byteLength) return 400
        return 204
      },
      async (url) => ({
        status: 200,
        bytes: url.includes('png') ? Uint8Array.from([...PNG.slice(0, -1), 0xff]) : PDF,
      }),
      'org/smoke',
    )
    expect(code).toBe(1)
  })

  it('QVR-167-AC5 accepts a PDF and a PNG that match byte for byte', async () => {
    const code = await runDocumentPresignSmoke(
      storage(),
      async (_url, _fields, bytes, contentType) => {
        if (contentType === 'application/pdf' && bytes.byteLength !== PDF.byteLength) return 400
        if (contentType === 'image/png' && bytes.byteLength !== PNG.byteLength) return 400
        return 204
      },
      async (url) => ({ status: 200, bytes: url.includes('png') ? PNG : PDF }),
      'org/smoke',
    )
    expect(code).toBe(0)
  })
})
