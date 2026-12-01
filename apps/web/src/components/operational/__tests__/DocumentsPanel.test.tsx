import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { DOCUMENT_MAX_BYTES, documentMaxSizeLabel } from '@quiver/types'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const upload = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  pending: false,
}))

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}))

vi.mock('@/hooks/useDocuments', () => ({
  useDocumentsForHost: () => ({ data: [], isLoading: false, isError: false }),
  useUploadDocumentMutation: () => ({
    mutateAsync: upload.mutateAsync,
    isPending: upload.pending,
  }),
  useDeactivateDocumentMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  DocumentUploadRejected: class DocumentUploadRejected extends Error {},
}))

function pdf(name: string, size: number): File {
  const file = new File([new Uint8Array(1)], name, { type: 'application/pdf' })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('DocumentsPanel', () => {
  beforeEach(() => {
    upload.mutateAsync.mockReset()
    upload.pending = false
    vi.mocked(toast.error).mockClear()
  })

  function renderPanel() {
    render(
      <DocumentsPanel
        inline
        hostType="location"
        hostSlug="locsluglocsluglocslug1"
        hostLabel="Main"
      />,
    )
  }

  it('QVR-180-WEB-02 refuses an over-cap file in the panel dialog before create', () => {
    renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /click to browse/i }))
    const dialog = screen.getByRole('dialog')
    const input = within(dialog).getByLabelText('File')
    fireEvent.change(input, {
      target: { files: [pdf('huge.pdf', DOCUMENT_MAX_BYTES + 1)] },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload' }))
    expect(toast.error).toHaveBeenCalledWith(
      `"huge.pdf" exceeds the ${documentMaxSizeLabel()} limit.`,
    )
    expect(upload.mutateAsync).not.toHaveBeenCalled()
  })

  it('QVR-180-WEB-04 opens the upload dialog from a drop on the list and does not upload yet', () => {
    renderPanel()
    fireEvent.drop(screen.getByRole('button', { name: /click to browse/i }), {
      dataTransfer: { files: [pdf('lease.pdf', 2048)] },
    })
    expect(screen.getByRole('heading', { name: 'Upload document' })).toBeInTheDocument()
    expect(screen.getByText('lease.pdf')).toBeInTheDocument()
    expect(upload.mutateAsync).not.toHaveBeenCalled()
  })

  it('QVR-180-WEB-05 ignores a list drop while an upload is in flight', () => {
    upload.pending = true
    renderPanel()
    fireEvent.drop(screen.getByRole('button', { name: /click to browse/i }), {
      dataTransfer: { files: [pdf('lease.pdf', 2048)] },
    })
    expect(screen.queryByRole('heading', { name: 'Upload document' })).not.toBeInTheDocument()
  })
})
