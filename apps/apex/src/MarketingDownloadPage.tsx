import { useEffect, useRef, useState } from 'react'
import { GuestApiError, createMarketingGuestApi } from '@quiver/api-client'
import { APEX_DOCUMENT_TITLE, marketingListDownloadPresentation } from '@quiver/types'
import { Alert, AlertDescription } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'

const marketingGuestApi = createMarketingGuestApi({
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
})

function LoadingState() {
  return (
    <div className="text-muted-foreground flex items-center gap-2 p-8 text-sm">
      <Spinner className="size-4" />
      Loading…
    </div>
  )
}

function grantSlugFromHash(): string {
  return window.location.hash.replace(/^#/, '').trim()
}

function isCurrentEpoch(epoch: { current: number }, captured: number): boolean {
  return epoch.current === captured
}

export function MarketingDownloadPage() {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'verified' | 'error' | 'empty'>(
    'loading',
  )
  const [message, setMessage] = useState<string | null>(null)
  const [attemptId, setAttemptId] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [sending, setSending] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [listName, setListName] = useState<string | null>(null)
  const [grantSlug, setGrantSlug] = useState('')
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
          setMessage('This link is invalid, expired, or no longer available.')
          setPhase('error')
        })
    }
    syncFromHash()
    window.addEventListener('hashchange', syncFromHash)
    return () => window.removeEventListener('hashchange', syncFromHash)
  }, [])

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

  function handleDownload() {
    const captured = epoch.current
    const slug = grantSlug
    setDownloading(true)
    void marketingGuestApi
      .downloadCsv(slug)
      .then(({ filename, csv }) => {
        if (!isCurrentEpoch(epoch, captured)) return
        const blob = new Blob([csv], { type: 'text/csv' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        document.body.appendChild(a)
        a.click()
        window.setTimeout(() => {
          a.remove()
          URL.revokeObjectURL(url)
        }, 1500)
      })
      .catch(() => {
        if (!isCurrentEpoch(epoch, captured)) return
        setMessage('Download unavailable.')
      })
      .finally(() => {
        if (!isCurrentEpoch(epoch, captured)) return
        setDownloading(false)
      })
  }

  if (phase === 'loading') return <LoadingState />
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
      <p className="text-muted-foreground text-sm">
        Request a code for the invited email address, then download the file.
      </p>
      {phase === 'ready' ? (
        <div className="space-y-3">
          <Button type="button" variant="outline" disabled={sending} onClick={handleSendEmail}>
            {sending ? 'Sending…' : 'Email me a code'}
          </Button>
          <label className="block text-sm font-medium">
            Email code
            <input
              className="border-input mt-1 w-full rounded-md border px-3 py-2"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="one-time-code"
              inputMode="numeric"
            />
          </label>
          <Button
            type="button"
            disabled={attemptId == null || code.trim().length === 0}
            onClick={handleVerify}
          >
            Verify
          </Button>
          {message != null && (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
        </div>
      ) : (
        <Button type="button" disabled={downloading} onClick={handleDownload}>
          {downloading ? 'Downloading…' : 'Download CSV'}
        </Button>
      )}
      {phase === 'verified' && message != null && (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
    </main>
  )
}
