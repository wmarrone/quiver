import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { APEX_DOCUMENT_TITLE } from '@quiver/types'
import { MarketingDownloadPage } from './MarketingDownloadPage'

const start = vi.hoisted(() => vi.fn())
const startEmailOtp = vi.hoisted(() => vi.fn())
const verify = vi.hoisted(() => vi.fn())
const downloadCsv = vi.hoisted(() => vi.fn())

vi.mock('@quiver/api-client', () => ({
  GuestApiError: class GuestApiError extends Error {
    readonly status: number
    constructor(message: string, status: number) {
      super(message)
      this.name = 'GuestApiError'
      this.status = status
    }
  },
  createMarketingGuestApi: () => ({
    start,
    startEmailOtp,
    verify,
    downloadCsv,
  }),
}))

const GRANT = 'grantslugaaaaaaaaaaaaaa'

function setHash(hash: string) {
  window.history.pushState(null, '', `/m${hash}`)
}

async function openReady(listName?: string) {
  setHash(`#${GRANT}`)
  start.mockResolvedValue(
    listName === undefined ? { grantSlug: GRANT } : { grantSlug: GRANT, listName },
  )
  render(<MarketingDownloadPage />)
  return screen.findByRole('heading')
}

describe('MarketingDownloadPage', () => {
  beforeEach(() => {
    start.mockReset()
    startEmailOtp.mockReset()
    verify.mockReset()
    downloadCsv.mockReset()
    document.title = APEX_DOCUMENT_TITLE
  })

  afterEach(() => {
    cleanup()
    document.title = APEX_DOCUMENT_TITLE
  })

  it('shows the name on the code step and the download step', async () => {
    const user = userEvent.setup()
    const heading = await openReady('North Clinic Recall')
    expect(heading).toHaveTextContent('Download support list: North Clinic Recall')
    expect(heading).toHaveAttribute('title', 'North Clinic Recall')
    await waitFor(() => expect(document.title).toBe('North Clinic Recall'))
    expect(heading.querySelector('script')).toBeNull()

    startEmailOtp.mockResolvedValue({ attemptId: 'attempt-1' })
    verify.mockResolvedValue({ verified: true })
    await user.click(screen.getByRole('button', { name: 'Email me a code' }))
    await user.type(screen.getByLabelText('Email code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    const downloaded = await screen.findByRole('heading')
    expect(downloaded).toHaveTextContent('Download support list: North Clinic Recall')
    expect(downloaded).toHaveAttribute('title', 'North Clinic Recall')
    await waitFor(() => expect(document.title).toBe('North Clinic Recall'))
  })

  it('truncates a long heading and keeps the full name on the title', async () => {
    const full = 'a'.repeat(81)
    const heading = await openReady(full)
    expect(heading).toHaveTextContent(`Download support list: ${'a'.repeat(79)}…`)
    expect(heading).toHaveAttribute('title', full)
    await waitFor(() => expect(document.title).toBe(`${'a'.repeat(79)}…`))
  })

  it('renders a hostile name as text', async () => {
    const hostile = '<script>alert(1)</script>'
    const heading = await openReady(hostile)
    expect(heading.textContent).toContain(hostile)
    expect(heading.innerHTML).toContain('&lt;script&gt;')
    expect(document.querySelector('script')).toBeNull()
  })

  it('uses the generic heading when listName is missing', async () => {
    const heading = await openReady()
    expect(heading).toHaveTextContent('Download support list')
    expect(heading).not.toHaveAttribute('title')
    expect(heading.textContent).not.toContain(':')
    expect(document.title).toBe(APEX_DOCUMENT_TITLE)
  })

  it('shows no name when the link is invalid', async () => {
    setHash(`#${GRANT}`)
    start.mockRejectedValue(new Error('no'))
    const view = render(<MarketingDownloadPage />)
    expect(await screen.findByText(/invalid, expired, or no longer available/)).toBeInTheDocument()
    expect(screen.queryByRole('heading')).toBeNull()
    expect(document.body.textContent).not.toContain('Download support list')
    expect(document.title).toBe(APEX_DOCUMENT_TITLE)
    view.unmount()
    expect(document.title).toBe(APEX_DOCUMENT_TITLE)
  })

  it('keeps the empty hash generic and restores the document title on unmount', async () => {
    setHash('')
    render(<MarketingDownloadPage />)
    expect(await screen.findByRole('heading')).toHaveTextContent('Support list')
    expect(screen.getByText(/Open the link from your invitation email/)).toBeInTheDocument()
    expect(document.title).toBe(APEX_DOCUMENT_TITLE)
    cleanup()

    await openReady('North Clinic Recall')
    await waitFor(() => expect(document.title).toBe('North Clinic Recall'))
    cleanup()
    expect(document.title).toBe(APEX_DOCUMENT_TITLE)
  })
})
