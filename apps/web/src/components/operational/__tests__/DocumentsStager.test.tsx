import { DocumentsStager, type StagedDocument } from '@/components/operational/DocumentsStager'
import { DOCUMENT_MAX_BYTES } from '@quiver/types'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}))

function Harness({
  defaultDocumentType = 'other' as const,
}: {
  defaultDocumentType?: StagedDocument['documentType']
}) {
  const [value, setValue] = useState<StagedDocument[]>([])
  return (
    <div>
      <DocumentsStager
        value={value}
        onChange={setValue}
        defaultDocumentType={defaultDocumentType}
      />
      <div data-testid="count">{value.length}</div>
      <div data-testid="titles">{value.map((v) => v.title).join('|')}</div>
      <div data-testid="types">{value.map((v) => v.documentType).join('|')}</div>
    </div>
  )
}

function makeFile(name: string, type: string, size = 100): File {
  const file = new File([new Uint8Array(size)], name, { type })
  // jsdom File.size is derived from the blob contents; pad when needed
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('DocumentsStager', () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockClear()
  })

  it('adds a valid PDF with default title and document type', async () => {
    const user = userEvent.setup()
    render(<Harness defaultDocumentType="contract" />)

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    expect(input).toBeTruthy()

    const file = makeFile('lease-agreement.pdf', 'application/pdf', 2048)
    await user.upload(input, file)

    await waitFor(() => {
      expect(screen.getByTestId('count')).toHaveTextContent('1')
    })
    expect(screen.getByTestId('titles')).toHaveTextContent('lease-agreement')
    expect(screen.getByTestId('types')).toHaveTextContent('contract')
    expect(screen.getByDisplayValue('lease-agreement')).toBeInTheDocument()
  })

  it('rejects disallowed content types', async () => {
    render(<Harness />)

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const file = makeFile('notes.txt', 'text/plain', 50)
    // Bypass accept-attribute filtering so our app-side guard runs.
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalled()
    })
    expect(screen.getByTestId('count')).toHaveTextContent('0')
  })

  it('rejects files over DOCUMENT_MAX_BYTES', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const file = makeFile('huge.pdf', 'application/pdf', DOCUMENT_MAX_BYTES + 1)
    await user.upload(input, file)

    expect(screen.getByTestId('count')).toHaveTextContent('0')
    expect(toast.error).toHaveBeenCalled()
  })

  it('allows editing the staged title', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, makeFile('scan.pdf', 'application/pdf', 100))

    const titleInput = await screen.findByDisplayValue('scan')
    await user.clear(titleInput)
    await user.type(titleInput, 'Signed lease')

    expect(screen.getByTestId('titles')).toHaveTextContent('Signed lease')
  })

  it('removes a staged file', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, makeFile('scan.pdf', 'application/pdf', 100))

    await waitFor(() => {
      expect(screen.getByTestId('count')).toHaveTextContent('1')
    })

    await user.click(screen.getByRole('button', { name: /Remove scan\.pdf/i }))

    expect(screen.getByTestId('count')).toHaveTextContent('0')
  })
})
