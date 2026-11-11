import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GuestApiError } from '@quiver/api-client'
import { APEX_DOCUMENT_TITLE } from '@quiver/types'
import { MarketingDownloadPage } from './MarketingDownloadPage'

const start = vi.hoisted(() => vi.fn())
const startEmailOtp = vi.hoisted(() => vi.fn())
const verify = vi.hoisted(() => vi.fn())
const downloadCsv = vi.hoisted(() => vi.fn())
const listRuns = vi.hoisted(() => vi.fn())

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
    listRuns,
  }),
}))

const GRANT = 'grantslugaaaaaaaaaaaaaa'

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
globalThis.ResizeObserver = ResizeObserverStub
const SLUG_B = 'grantslugbbbbbbbbbbbbbbb'

function goToHash(hash: string) {
  window.history.pushState(null, '', `/m${hash}`)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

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
    listRuns.mockReset()
    listRuns.mockResolvedValue({
      runs: [
        {
          runSlug: 'r1r1r1r1r1r1r1r1r1r1r1r1',
          evaluationAt: '2026-11-03T00:00:00.000Z',
          snapshotLiveCount: 2,
          downloadedByYou: false,
        },
      ],
      earlierItems: null,
      lastDownloadedAt: null,
    })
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

  it('resets a verified page when the hash changes and binds later calls to the new slug', async () => {
    const user = userEvent.setup()
    let resolveB: (value: { grantSlug: string; listName: string }) => void = () => undefined
    const pendingB = new Promise<{ grantSlug: string; listName: string }>((resolve) => {
      resolveB = resolve
    })
    start.mockImplementation((slug: string) => {
      if (slug === SLUG_B) return pendingB
      return Promise.resolve({ grantSlug: slug, listName: 'List A' })
    })
    setHash(`#${GRANT}`)
    const view = render(<MarketingDownloadPage />)
    expect(await screen.findByRole('heading')).toHaveTextContent('Download support list: List A')
    startEmailOtp.mockResolvedValue({ attemptId: 'attempt-a' })
    verify.mockResolvedValue({ verified: true })
    await user.click(screen.getByRole('button', { name: 'Email me a code' }))
    await user.type(screen.getByLabelText('Email code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    expect(await screen.findByRole('button', { name: 'Download CSV' })).toBeInTheDocument()

    const startsBefore = start.mock.calls.length
    goToHash(`#${SLUG_B}`)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Download CSV' })).toBeNull())
    expect(start).toHaveBeenCalledWith(SLUG_B)
    expect(start.mock.calls.length).toBeGreaterThan(startsBefore)
    resolveB({ grantSlug: SLUG_B, listName: 'List B' })
    expect(await screen.findByRole('heading')).toHaveTextContent('Download support list: List B')

    startEmailOtp.mockResolvedValue({ attemptId: 'attempt-b' })
    verify.mockResolvedValue({ verified: true })
    downloadCsv.mockResolvedValue({ filename: 'list-b.csv', csv: 'Grace' })
    await user.click(screen.getByRole('button', { name: 'Email me a code' }))
    expect(startEmailOtp).toHaveBeenLastCalledWith(SLUG_B)
    await user.type(screen.getByLabelText('Email code'), '654321')
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    expect(verify).toHaveBeenLastCalledWith({
      grantSlug: SLUG_B,
      attemptId: 'attempt-b',
      code: '654321',
    })
    await user.click(await screen.findByRole('button', { name: 'Download CSV' }))
    expect(downloadCsv).toHaveBeenCalledWith(SLUG_B)

    const callsAtUnmount = start.mock.calls.length
    view.unmount()
    goToHash('#grantslugcccccccccccccccc')
    expect(start.mock.calls.length).toBe(callsAtUnmount)
  })

  it('ignores a late start from the previous hash', async () => {
    let resolveA: (value: { grantSlug: string; listName: string }) => void = () => undefined
    const pendingA = new Promise<{ grantSlug: string; listName: string }>((resolve) => {
      resolveA = resolve
    })
    start.mockImplementation((slug: string) => {
      if (slug === GRANT) return pendingA
      return Promise.resolve({ grantSlug: slug, listName: 'List B' })
    })
    setHash(`#${GRANT}`)
    render(<MarketingDownloadPage />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    goToHash(`#${SLUG_B}`)
    expect(await screen.findByRole('heading')).toHaveTextContent('Download support list: List B')
    resolveA({ grantSlug: GRANT, listName: 'List A' })
    await waitFor(() =>
      expect(screen.getByRole('heading')).toHaveTextContent('Download support list: List B'),
    )
    expect(screen.queryByText('Download support list: List A')).toBeNull()
  })

  it('ignores a late email rejection and finally from the previous hash', async () => {
    const user = userEvent.setup()
    let rejectEmail: (err: Error) => void = () => undefined
    const pendingEmail = new Promise<{ attemptId: string }>((_resolve, reject) => {
      rejectEmail = reject
    })
    start.mockImplementation((slug: string) =>
      Promise.resolve({ grantSlug: slug, listName: slug === GRANT ? 'List A' : 'List B' }),
    )
    startEmailOtp.mockImplementation((slug: string) => {
      if (slug === GRANT) return pendingEmail
      return new Promise<{ attemptId: string }>(() => undefined)
    })
    setHash(`#${GRANT}`)
    render(<MarketingDownloadPage />)
    await user.click(await screen.findByRole('button', { name: 'Email me a code' }))
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeInTheDocument()
    goToHash(`#${SLUG_B}`)
    await user.click(await screen.findByRole('button', { name: 'Email me a code' }))
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeInTheDocument()
    rejectEmail(new Error('late'))
    await waitFor(() => expect(startEmailOtp).toHaveBeenCalledWith(SLUG_B))
    expect(screen.queryByText('Could not send the code')).toBeNull()
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeInTheDocument()
  })

  async function reachPicker(user: ReturnType<typeof userEvent.setup>) {
    startEmailOtp.mockResolvedValue({ attemptId: 'attempt-1' })
    verify.mockResolvedValue({ verified: true })
    await user.click(screen.getByRole('button', { name: 'Email me a code' }))
    await user.type(screen.getByLabelText('Email code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    return screen.findByRole('button', { name: 'Download CSV' })
  }

  it('QVR-155-AC1 starts with Full list checked', async () => {
    const user = userEvent.setup()
    await openReady('North Clinic Recall')
    await reachPicker(user)
    expect(screen.getByRole('checkbox', { name: /Full list/ })).toBeChecked()
  })

  it('QVR-155-AC5 checks only runs not downloaded yet and never Earlier items', async () => {
    const user = userEvent.setup()
    const lastDownloadedAt = '2026-11-02T00:00:00.000Z'
    listRuns.mockResolvedValue({
      runs: [
        {
          runSlug: 'r4r4r4r4r4r4r4r4r4r4r4r4',
          evaluationAt: lastDownloadedAt,
          snapshotLiveCount: 1,
          downloadedByYou: false,
        },
        {
          runSlug: 'r1r1r1r1r1r1r1r1r1r1r1r1',
          evaluationAt: '2026-11-05T00:00:00.000Z',
          snapshotLiveCount: 2,
          downloadedByYou: true,
        },
      ],
      earlierItems: { snapshotLiveCount: 3, downloadedByYou: false },
      lastDownloadedAt,
    })
    await openReady('North Clinic Recall')
    await reachPicker(user)
    await user.click(screen.getByRole('button', { name: 'Since my last download' }))
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes[0]).not.toBeChecked()
    expect(boxes[1]).toBeChecked()
    expect(boxes[2]).not.toBeChecked()
    expect(boxes[3]).not.toBeChecked()
  })

  it('QVR-155-AC5 disables the shortcut when there is no history', async () => {
    const user = userEvent.setup()
    await openReady('North Clinic Recall')
    await reachPicker(user)
    const shortcut = screen.getByRole('button', { name: 'Since my last download' })
    expect(shortcut).toBeDisabled()
    await user.hover(shortcut.parentElement ?? shortcut)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('No previous download')
  })

  it('QVR-155-AC12 shows the invalid-link copy after a CSV 400 and does not fall back', async () => {
    const user = userEvent.setup()
    await openReady('North Clinic Recall')
    await reachPicker(user)
    downloadCsv.mockRejectedValue(new GuestApiError('Download unavailable', 400))
    await user.click(screen.getByRole('checkbox', { name: /Full list/ }))
    await user.click(screen.getByRole('checkbox', { name: /r1r1r1r1r1r1r1r1r1r1r1r1|· 2/ }))
    await user.click(screen.getByRole('button', { name: 'Download CSV' }))
    expect(await screen.findByText(INVALID)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Download CSV' })).toBeNull()
    expect(downloadCsv).toHaveBeenCalledTimes(1)
    expect(downloadCsv.mock.calls[0]?.[0]).toBe(GRANT)
    expect(downloadCsv.mock.calls[0]?.[1]).toEqual({
      runSlugs: ['r1r1r1r1r1r1r1r1r1r1r1r1'],
      earlierItems: false,
    })
  })

  it('QVR-155-AC15 disables Download when the checked counts sum to 0', async () => {
    const user = userEvent.setup()
    listRuns.mockResolvedValue({
      runs: [],
      earlierItems: { snapshotLiveCount: 0, downloadedByYou: false },
      lastDownloadedAt: null,
    })
    await openReady('North Clinic Recall')
    await reachPicker(user)
    expect(screen.queryByRole('checkbox', { name: /r1r1r1r1r1r1r1r1r1r1r1r1/ })).toBeNull()
    expect(screen.getByRole('checkbox', { name: /Full list/ })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Earlier items/ })).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /Earlier items/ }))
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeDisabled()
    expect(screen.getByText('No items in this selection')).toBeInTheDocument()
    expect(downloadCsv).not.toHaveBeenCalled()
  })

  it('QVR-155-D21 falls back only for a runs-read 404', async () => {
    const user = userEvent.setup()
    listRuns.mockRejectedValue(new GuestApiError('missing', 404))
    downloadCsv.mockResolvedValue({ filename: 'list.csv', csv: 'patient.given_name\r\n' })
    await openReady('North Clinic Recall')
    await reachPicker(user)
    expect(screen.queryByRole('checkbox')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Download CSV' }))
    expect(downloadCsv).toHaveBeenCalledTimes(1)
    expect(downloadCsv.mock.calls[0]).toEqual([GRANT])

    cleanup()
    listRuns.mockRejectedValue(new GuestApiError('no', 400))
    await openReady('North Clinic Recall')
    startEmailOtp.mockResolvedValue({ attemptId: 'attempt-1' })
    verify.mockResolvedValue({ verified: true })
    await user.click(await screen.findByRole('button', { name: 'Email me a code' }))
    await user.type(screen.getByLabelText('Email code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    expect(await screen.findByText(INVALID)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Download CSV' })).toBeNull()
    expect(downloadCsv).toHaveBeenCalledTimes(1)

    cleanup()
    downloadCsv.mockClear()
    listRuns.mockRejectedValue(new GuestApiError('no', 500))
    await openReady('North Clinic Recall')
    startEmailOtp.mockResolvedValue({ attemptId: 'attempt-1' })
    verify.mockResolvedValue({ verified: true })
    await user.click(await screen.findByRole('button', { name: 'Email me a code' }))
    await user.type(screen.getByLabelText('Email code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    expect(await screen.findByText('Download unavailable.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Download CSV' })).toBeNull()
    expect(downloadCsv).not.toHaveBeenCalled()
  })

  it('QVR-155-D21 keeps a non-400 CSV error on the picker', async () => {
    const user = userEvent.setup()
    await openReady('North Clinic Recall')
    await reachPicker(user)
    downloadCsv.mockRejectedValue(new GuestApiError('Download unavailable', 503))
    await user.click(screen.getByRole('checkbox', { name: /· 2/ }))
    await user.click(screen.getByRole('button', { name: 'Download CSV' }))
    expect(await screen.findByText('Download unavailable.')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Full list/ })).toBeInTheDocument()
    expect(downloadCsv).toHaveBeenCalledTimes(1)
    expect(downloadCsv.mock.calls[0]?.[1]).toEqual({
      runSlugs: ['r1r1r1r1r1r1r1r1r1r1r1r1'],
      earlierItems: false,
    })
  })
})

const INVALID = 'This link is invalid, expired, or no longer available.'
