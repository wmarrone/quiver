import { useEffect, useRef, useState } from 'react'
import { GuestApiError, createMarketingGuestApi } from '@quiver/api-client'
import {
  APEX_DOCUMENT_TITLE,
  marketingListDownloadPresentation,
  type MarketingGuestDownloadSelection,
} from '@quiver/types'
import { Alert, AlertDescription } from '@quiver/core-ui/components/ui/alert'
import {
  LoadingState,
  ReadyStep,
  VerifiedStep,
  saveCsvFile,
  type RunsView,
} from './MarketingDownloadChrome'

const marketingGuestApi = createMarketingGuestApi({
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
})

const INVALID_LINK = 'This link is invalid, expired, or no longer available.'

type Phase = 'loading' | 'ready' | 'verified' | 'error' | 'empty'

function grantSlugFromHash(): string {
  return window.location.hash.replace(/^#/, '').trim()
}

function isCurrentEpoch(epoch: { current: number }, captured: number): boolean {
  return epoch.current === captured
}

function runsFailure(err: unknown): 'invalid' | 'fallback' | 'unavailable' {
  if (err instanceof GuestApiError && err.status === 400) return 'invalid'
  if (err instanceof GuestApiError && err.status === 404) return 'fallback'
  return 'unavailable'
}

export function MarketingDownloadPage() {
  const [phase, setPhase] = useState<Phase>('loading')
  const [message, setMessage] = useState<string | null>(null)
  const [attemptId, setAttemptId] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [sending, setSending] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [listName, setListName] = useState<string | null>(null)
  const [grantSlug, setGrantSlug] = useState('')
  const [runsView, setRunsView] = useState<RunsView>({ status: 'loading' })
  const epoch = useRef(0)
  const presentation = marketingListDownloadPresentation(listName)

  useEffect(() => {
    function syncFromHash() {
      const captured = epoch.current + 1
      epoch.current = captured
      const slug = grantSlugFromHash()
      setGrantSlug(slug)
      setPhase(slug.length === 0 ? 'empty' : 'loading')
      setMessage(null)
      setAttemptId(null)
      setCode('')
      setSending(false)
      setDownloading(false)
      setListName(null)
      setRunsView({ status: 'loading' })
      if (slug.length === 0) return
      void marketingGuestApi
        .start(slug)
        .then((body) => {
          if (!isCurrentEpoch(epoch, captured)) return
          setListName(body.listName ?? null)
          setPhase('ready')
        })
        .catch(() => {
          if (!isCurrentEpoch(epoch, captured)) return
          setMessage(INVALID_LINK)
          setPhase('error')
        })
    }
    syncFromHash()
    window.addEventListener('hashchange', syncFromHash)
    return () => window.removeEventListener('hashchange', syncFromHash)
  }, [])

  useEffect(() => {
    if (phase !== 'verified') return
    const captured = epoch.current
    const slug = grantSlug
    setRunsView({ status: 'loading' })
    void marketingGuestApi.listRuns(slug).then(
      (body) => {
        if (!isCurrentEpoch(epoch, captured)) return
        setRunsView({ status: 'ready', body })
      },
      (err: unknown) => {
        if (!isCurrentEpoch(epoch, captured)) return
        const kind = runsFailure(err)
        if (kind === 'invalid') {
          setMessage(INVALID_LINK)
          setPhase('error')
          return
        }
        setRunsView({ status: kind })
        if (kind === 'unavailable') setMessage('Download unavailable.')
      },
    )
  }, [phase, grantSlug])

  useEffect(() => {
    const named = phase === 'ready' || phase === 'verified'
    document.title =
      named && presentation.documentTitle != null ? presentation.documentTitle : APEX_DOCUMENT_TITLE
    return () => {
      document.title = APEX_DOCUMENT_TITLE
    }
  }, [phase, presentation.documentTitle])

  function handleSendEmail() {
    const captured = epoch.current
    const slug = grantSlug
    setSending(true)
    setMessage(null)
    void marketingGuestApi
      .startEmailOtp(slug)
      .then((result) => {
        if (!isCurrentEpoch(epoch, captured)) return
        setAttemptId(result.attemptId)
        if (result.devCode != null) setCode(result.devCode)
      })
      .catch((err: unknown) => {
        if (!isCurrentEpoch(epoch, captured)) return
        setMessage(err instanceof GuestApiError ? err.message : 'Could not send the code')
      })
      .finally(() => {
        if (!isCurrentEpoch(epoch, captured)) return
        setSending(false)
      })
  }

  function handleVerify() {
    if (attemptId == null) return
    const captured = epoch.current
    const slug = grantSlug
    void marketingGuestApi
      .verify({ grantSlug: slug, attemptId, code: code.trim() })
      .then(() => {
        if (!isCurrentEpoch(epoch, captured)) return
        setPhase('verified')
      })
      .catch(() => {
        if (!isCurrentEpoch(epoch, captured)) return
        setMessage('That code is not valid.')
      })
  }

  function handleDownload(selection: MarketingGuestDownloadSelection | null) {
    const captured = epoch.current
    const slug = grantSlug
    setDownloading(true)
    setMessage(null)
    const request =
      selection == null
        ? marketingGuestApi.downloadCsv(slug)
        : marketingGuestApi.downloadCsv(slug, selection)
    void request
      .then(({ filename, csv }) => {
        if (!isCurrentEpoch(epoch, captured)) return
        saveCsvFile(filename, csv)
      })
      .catch((err: unknown) => {
        if (!isCurrentEpoch(epoch, captured)) return
        if (err instanceof GuestApiError && err.status === 400) {
          setMessage(INVALID_LINK)
          setPhase('error')
          return
        }
        setMessage('Download unavailable.')
      })
      .finally(() => {
        if (!isCurrentEpoch(epoch, captured)) return
        setDownloading(false)
      })
  }

  if (phase === 'loading' || (phase === 'verified' && runsView.status === 'loading')) {
    return <LoadingState />
  }
  if (phase === 'empty') {
    return (
      <main className="mx-auto max-w-lg p-8">
        <h1 className="text-h2">Support list</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          Open the link from your invitation email.
        </p>
      </main>
    )
  }
  if (phase === 'error') {
    return (
      <div className="p-8">
        <Alert variant="destructive">
          <AlertDescription>{message ?? 'This link is not available.'}</AlertDescription>
        </Alert>
      </div>
    )
  }

  return (
    <main className="mx-auto max-w-lg space-y-4 p-8">
      <h1 className="text-h2" title={presentation.title ?? undefined}>
        {presentation.heading}
      </h1>
      {phase === 'ready' ? (
        <ReadyStep
          code={code}
          sending={sending}
          attemptId={attemptId}
          message={message}
          onCode={setCode}
          onSend={handleSendEmail}
          onVerify={handleVerify}
        />
      ) : (
        <VerifiedStep
          runsView={runsView}
          downloading={downloading}
          message={message}
          onDownload={handleDownload}
        />
      )}
    </main>
  )
}
