import type { MarketingGuestDownloadSelection, MarketingGuestRunsResponse } from '@quiver/types'
import { Alert, AlertDescription } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { MarketingRunPicker } from './MarketingRunPicker'

export type RunsView =
  | { status: 'loading' }
  | { status: 'ready'; body: MarketingGuestRunsResponse }
  | { status: 'fallback' }
  | { status: 'unavailable' }

export function LoadingState() {
  return (
    <div className="text-muted-foreground flex items-center gap-2 p-8 text-sm">
      <Spinner className="size-4" />
      Loading…
    </div>
  )
}

export function saveCsvFile(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  window.setTimeout(() => {
    anchor.remove()
    URL.revokeObjectURL(url)
  }, 1500)
}

export function ReadyStep({
  code,
  sending,
  attemptId,
  message,
  onCode,
  onSend,
  onVerify,
}: {
  code: string
  sending: boolean
  attemptId: string | null
  message: string | null
  onCode: (value: string) => void
  onSend: () => void
  onVerify: () => void
}) {
  return (
    <div className="space-y-3">
      <p className="text-muted-foreground text-sm">
        Request a code for the invited email address, then download the file.
      </p>
      <Button type="button" variant="outline" disabled={sending} onClick={onSend}>
        {sending ? 'Sending…' : 'Email me a code'}
      </Button>
      <label className="block text-sm font-medium">
        Email code
        <input
          className="border-input mt-1 w-full rounded-md border px-3 py-2"
          value={code}
          onChange={(event) => onCode(event.target.value)}
          autoComplete="one-time-code"
          inputMode="numeric"
        />
      </label>
      <Button
        type="button"
        disabled={attemptId == null || code.trim().length === 0}
        onClick={onVerify}
      >
        Verify
      </Button>
      {message != null && (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

export function VerifiedStep({
  runsView,
  downloading,
  message,
  onDownload,
}: {
  runsView: RunsView
  downloading: boolean
  message: string | null
  onDownload: (selection: MarketingGuestDownloadSelection | null) => void
}) {
  return (
    <div className="space-y-3">
      {runsView.status === 'ready' && (
        <MarketingRunPicker
          body={runsView.body}
          downloading={downloading}
          onDownload={onDownload}
        />
      )}
      {runsView.status === 'fallback' && (
        <Button type="button" disabled={downloading} onClick={() => onDownload(null)}>
          {downloading ? 'Downloading…' : 'Download CSV'}
        </Button>
      )}
      {message != null && (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}
