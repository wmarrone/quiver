import { performDocumentUpload } from '@/hooks/useDocuments'
import { DOCUMENT_MAX_BYTES } from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'

function pdf(name: string, size: number): File {
  const file = new File([new Uint8Array(1)], name, { type: 'application/pdf' })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('performDocumentUpload', () => {
  it('QVR-180-WEB-09 does not PUT when the create response has no upload credential', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const create = vi.fn().mockResolvedValue({ document: { slug: 'docslugdocslugdocslug1' } })
    const confirm = vi.fn()
    await expect(
      performDocumentUpload(
        { create, confirm } as never,
        undefined,
        {
          hostType: 'location',
          hostSlug: 'locsluglocsluglocslug1',
          documentType: 'contract',
          title: 'Lease',
        },
        pdf('lease.pdf', 100),
      ),
    ).rejects.toThrow('Upload failed (missing credential)')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('refuses an over-cap file before create', async () => {
    const create = vi.fn()
    await expect(
      performDocumentUpload(
        { create, confirm: vi.fn() } as never,
        undefined,
        {
          hostType: 'location',
          hostSlug: 'locsluglocsluglocslug1',
          documentType: 'contract',
          title: 'Huge',
        },
        pdf('huge.pdf', DOCUMENT_MAX_BYTES + 1),
      ),
    ).rejects.toThrow(/exceeds the/)
    expect(create).not.toHaveBeenCalled()
  })
})
