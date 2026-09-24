import type { ReactNode } from 'react'
import type { NoahEsConnectionResponse, NoahEsOperatorStatus } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

const STATUS_LABEL: Record<NoahEsOperatorStatus, string> = {
  not_started: 'Not started',
  link_issued: 'Link issued',
  pending_approval: 'Pending approval',
  connected_full: 'Connected — full',
  connected_partial: 'Connected — partial',
  denied: 'Denied',
  expired: 'Expired',
  revoked: 'Revoked',
}

const MINT_STATUSES: ReadonlySet<NoahEsOperatorStatus> = new Set([
  'not_started',
  'link_issued',
  'pending_approval',
  'expired',
])

export function NoahEsFeatureGate({
  enabled,
  children,
}: {
  enabled: boolean
  children: ReactNode
}): ReactNode {
  if (!enabled) {
    return <p>Not found</p>
  }
  return children
}

export function NoahEsConnectionPanel({
  loading,
  error,
  connection,
  mintedUrl,
  mintError,
  refreshError,
  minting,
  refreshing,
  onMint,
  onRefresh,
}: {
  loading: boolean
  error: boolean
  connection: NoahEsConnectionResponse | undefined
  mintedUrl: string | null
  mintError: string | null
  refreshError: string | null
  minting: boolean
  refreshing: boolean
  onMint: () => void
  onRefresh: () => void
}): ReactNode {
  if (loading) {
    return (
      <div className="w-full space-y-4" aria-busy="true">
        <p>Loading NOAH ES status</p>
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (error || connection == null) {
    return <p>NOAH ES status could not be loaded.</p>
  }
  const status = connection.operatorStatus
  return (
    <div className="w-full space-y-4">
      <p>
        Status: <strong>{STATUS_LABEL[status]}</strong>
      </p>
      {connection.source != null ? <p>Source: {connection.source}</p> : null}
      {status === 'connected_partial' ? (
        <div role="status">
          <p>Connected — partial. Some requested fields were denied or are still pending.</p>
          {connection.grantSummary.denied.length > 0 ? (
            <ul>
              {connection.grantSummary.denied.map((name) => (
                <li key={`denied-${name}`}>Denied: {name}</li>
              ))}
            </ul>
          ) : null}
          {connection.grantSummary.pending.length > 0 ? (
            <ul>
              {connection.grantSummary.pending.map((name) => (
                <li key={`pending-${name}`}>Pending: {name}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {status === 'connected_full' ? <p>Every requested field and data type is granted.</p> : null}
      {status === 'denied' ? <p>The NOAH account admin denied the request.</p> : null}
      {status === 'revoked' ? <p>A previous grant is no longer available.</p> : null}
      {status === 'expired' ? <p>The approval link expired unused. Mint another link.</p> : null}
      {status === 'pending_approval' ? (
        <p>The portal was opened. Refresh after the NOAH admin approves or denies.</p>
      ) : null}
      {connection.lastFailure === 'client_credentials_rejected' ? (
        <p>
          HIMSA rejected the app credentials. The link is still issued. This is the question of one
          HIMSA registration versus two, not a denied practice.
        </p>
      ) : null}
      {mintedUrl != null ? (
        <div>
          <p>
            This link is shown once. Quiver does not send it. Copy it now. Reloading this page
            clears it.
          </p>
          <p data-testid="noah-es-minted-url">{mintedUrl}</p>
          <Button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(mintedUrl)
            }}
          >
            Copy link
          </Button>
        </div>
      ) : status === 'link_issued' ? (
        <p>
          A link was issued. It is not shown again. Mint a new link if the previous one was lost.
        </p>
      ) : null}
      {mintError != null ? <p>{mintError}</p> : null}
      {refreshError != null ? <p>{refreshError}</p> : null}
      <div className="flex gap-2">
        {MINT_STATUSES.has(status) ? (
          <Button type="button" onClick={onMint} disabled={minting}>
            Mint approval link
          </Button>
        ) : null}
        {status !== 'not_started' ? (
          <Button type="button" onClick={onRefresh} disabled={refreshing}>
            Refresh grant
          </Button>
        ) : null}
      </div>
    </div>
  )
}
