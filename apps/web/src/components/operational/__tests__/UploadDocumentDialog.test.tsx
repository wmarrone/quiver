import { UploadDocumentDialog } from '@/components/operational/UploadDocumentDialog'
import { DOCUMENT_MAX_BYTES, documentMaxSizeLabel } from '@quiver/types'
import { fireEvent, render, screen } from '@testing-library/react'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const upload = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  pending: false,
}))

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({
    data: {
      principal: { orgSlug: 'practiceorgslug1234567', orgType: 2, homeOrgType: 2 },
      impersonation: null,
    },
  }),
}))

vi.mock('@/hooks/useOpsScopePractices', () => ({
  useOpsScopePracticesQuery: () => ({ data: { practices: [] } }),
}))

vi.mock('@/hooks/useLocations', () => ({
  useLocationsList: () => ({ data: [] }),
}))

vi.mock('@/hooks/useEquipment', () => ({
  useEquipmentList: () => ({ data: [] }),
}))

vi.mock('@/hooks/useOpsLicenses', () => ({
  useOpsLicensesList: () => ({ data: [] }),
}))

vi.mock('@/hooks/useVendorContracts', () => ({
  useVendorContractsList: () => ({ data: [] }),
}))

vi.mock('@/hooks/useVendors', () => ({
  useVendorsList: () => ({ data: [] }),
}))

vi.mock('@/hooks/useDocuments', () => ({
  useUploadDocumentMutation: () => ({
    mutateAsync: upload.mutateAsync,
    isPending: upload.pending,
  }),
  DocumentUploadRejected: class DocumentUploadRejected extends Error {},
}))

function pdf(name: string, size: number): File {
  const file = new File([new Uint8Array(1)], name, { type: 'application/pdf' })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('UploadDocumentDialog', () => {
  beforeEach(() => {
    upload.mutateAsync.mockReset()
    upload.pending = false
    vi.mocked(toast.error).mockClear()
  })

  it('QVR-180-WEB-02 refuses an over-cap file before create', () => {
    render(<UploadDocumentDialog open onOpenChange={() => {}} />)
    const input = document.getElementById('org-doc-file') as HTMLInputElement
    fireEvent.change(input, {
      target: { files: [pdf('huge.pdf', DOCUMENT_MAX_BYTES + 1)] },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(toast.error).toHaveBeenCalledWith(
      `"huge.pdf" exceeds the ${documentMaxSizeLabel()} limit.`,
    )
    expect(upload.mutateAsync).not.toHaveBeenCalled()
  })

  it('QVR-180-WEB-04 selects a dropped file and still waits for Upload', () => {
    render(<UploadDocumentDialog open onOpenChange={() => {}} />)
    fireEvent.drop(screen.getByTestId('document-drop'), {
      dataTransfer: { files: [pdf('lease.pdf', 2048)] },
    })
    expect(screen.getByText('lease.pdf')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(upload.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        file: expect.objectContaining({ name: 'lease.pdf' }),
      }),
    )
  })

  it('QVR-180-WEB-05 ignores a drop while an upload is in flight', () => {
    upload.pending = true
    render(<UploadDocumentDialog open onOpenChange={() => {}} />)
    fireEvent.drop(screen.getByTestId('document-drop'), {
      dataTransfer: { files: [pdf('lease.pdf', 2048)] },
    })
    expect(upload.mutateAsync).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Uploading…' })).toBeDisabled()
    expect(screen.queryByText('lease.pdf')).not.toBeInTheDocument()
  })

  it('QVR-180-WEB-08 keeps the labeled file input and a visible focus state', () => {
    render(<UploadDocumentDialog open onOpenChange={() => {}} />)
    const input = screen.getByLabelText('File')
    expect(input).toBeInTheDocument()
    expect(input.className).toContain('sr-only')
    expect(input.closest('[data-testid="document-drop"]')?.className).toContain(
      'has-[:focus-visible]:outline-2',
    )
  })
})
