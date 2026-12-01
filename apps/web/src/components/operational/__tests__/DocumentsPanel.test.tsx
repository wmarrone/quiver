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
    fireEvent.click(screen.getByRole('button', { name: /upload a document/i }))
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
    fireEvent.drop(screen.getByRole('button', { name: /upload a document/i }), {
      dataTransfer: { files: [pdf('lease.pdf', 2048)] },
    })
    expect(screen.getByRole('heading', { name: 'Upload document' })).toBeInTheDocument()
    expect(screen.getByText('lease.pdf')).toBeInTheDocument()
    expect(upload.mutateAsync).not.toHaveBeenCalled()
  })

  it('QVR-180-WEB-05 ignores a list drop while an upload is in flight', () => {
    upload.pending = true
    renderPanel()
    fireEvent.drop(screen.getByRole('button', { name: /upload a document/i }), {
      dataTransfer: { files: [pdf('lease.pdf', 2048)] },
    })
    expect(screen.queryByRole('heading', { name: 'Upload document' })).not.toBeInTheDocument()
  })

  it('QVR-180-WEB-08 shows a focus ring on the panel file field', () => {
    renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /upload a document/i }))
    const input = within(screen.getByRole('dialog')).getByLabelText('File')
    expect(input.closest('[data-testid="document-drop"]')?.className).toContain(
      'has-[:focus-visible]:outline-2',
    )
  })

  it('QVR-180-WEB-04 resets the form when a later drop replaces a cancelled upload', () => {
    renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /upload a document/i }))
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('File'), {
      target: { files: [pdf('lease.pdf', 2048)] },
    })
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Old lease' } })
    fireEvent.change(within(dialog).getByLabelText('Notes'), { target: { value: 'keep me' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    fireEvent.drop(screen.getByRole('button', { name: /upload a document/i }), {
      dataTransfer: { files: [pdf('policy.pdf', 4096)] },
    })
    const next = screen.getByRole('dialog')
    expect(within(next).getByText('policy.pdf')).toBeInTheDocument()
    expect(within(next).getByLabelText('Title')).toHaveValue('policy')
    expect(within(next).getByLabelText('Notes')).toHaveValue('')
    expect(within(next).queryByText('lease.pdf')).not.toBeInTheDocument()
  })
})
