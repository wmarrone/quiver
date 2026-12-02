import { DocumentsStager, type StagedDocument } from '@/components/operational/DocumentsStager'
import { DOCUMENT_MAX_BYTES, documentMaxSizeLabel } from '@quiver/types'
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
    expect(toast.error).toHaveBeenCalledWith(
      `"huge.pdf" exceeds the ${documentMaxSizeLabel()} limit.`,
    )
  })

  it('QVR-180-WEB-03 rejects an over-cap drop, a bad type, and keeps the good file in a mixed drop', () => {
    render(<Harness />)
    const surface = screen.getByTestId('document-drop')
    fireEvent.drop(surface, {
      dataTransfer: { files: [makeFile('huge.pdf', 'application/pdf', DOCUMENT_MAX_BYTES + 1)] },
    })
    expect(screen.getByTestId('count')).toHaveTextContent('0')
    expect(toast.error).toHaveBeenCalledWith(
      `"huge.pdf" exceeds the ${documentMaxSizeLabel()} limit.`,
    )

    vi.mocked(toast.error).mockClear()
    fireEvent.drop(surface, {
      dataTransfer: { files: [makeFile('notes.txt', 'text/plain', 20)] },
    })
    expect(screen.getByTestId('count')).toHaveTextContent('0')
    expect(toast.error).toHaveBeenCalledWith(
      '"notes.txt" is not an allowed type. Use PDF, Word, JPEG, or PNG.',
    )

    vi.mocked(toast.error).mockClear()
    fireEvent.drop(surface, {
      dataTransfer: {
        files: [
          makeFile('lease.pdf', 'application/pdf', 100),
          makeFile('huge.pdf', 'application/pdf', DOCUMENT_MAX_BYTES + 1),
          makeFile('notes.txt', 'text/plain', 20),
        ],
      },
    })
    expect(screen.getByTestId('count')).toHaveTextContent('1')
    expect(toast.error).toHaveBeenCalledTimes(2)
  })

  it('QVR-180-WEB-04 stages a valid dropped file', () => {
    render(<Harness />)
    fireEvent.drop(screen.getByTestId('document-drop'), {
      dataTransfer: { files: [makeFile('lease.pdf', 'application/pdf', 100)] },
    })
    expect(screen.getByTestId('count')).toHaveTextContent('1')
    expect(screen.getByTestId('titles')).toHaveTextContent('lease')
  })

  it('QVR-180-WEB-05 ignores a drop while the stager is disabled', () => {
    const onChange = vi.fn()
    render(<DocumentsStager value={[]} onChange={onChange} disabled />)
    fireEvent.drop(screen.getByTestId('document-drop'), {
      dataTransfer: { files: [makeFile('lease.pdf', 'application/pdf', 100)] },
    })
    expect(onChange).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('QVR-180-WEB-08 keeps Add files and hides the drop sentence on a coarse pointer', () => {
    const matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    vi.stubGlobal('matchMedia', matchMedia)
    render(<Harness />)
    expect(screen.getByRole('button', { name: /add files/i })).toBeInTheDocument()
    expect(screen.getByText(/Max 100 MB each/)).toBeInTheDocument()
    expect(screen.queryByText(/drop files here/i)).not.toBeInTheDocument()
    vi.unstubAllGlobals()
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
