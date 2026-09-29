import { useEffect, useState, type ReactNode } from 'react'
import type { NoahEsConnectionResponse, NoahEsOperatorStatus } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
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

export function NoahEsConnectionPanel({
  loading,
  error,
  connection,
  startError,
  refreshError,
  starting,
  refreshing,
  onStart,
  onRefresh,
}: {
  loading: boolean
  error: boolean
  connection: NoahEsConnectionResponse | undefined
  startError: string | null
  refreshError: string | null
  starting: boolean
  refreshing: boolean
  onStart: (tenantId: string) => void
  onRefresh: () => void
}): ReactNode {
  const [tenantDraft, setTenantDraft] = useState(connection?.claimedTenantId ?? '')
  const retryTenantId = connection?.tenantId == null ? (connection?.claimedTenantId ?? null) : null
  useEffect(() => {
    if (retryTenantId != null) {
      setTenantDraft(retryTenantId)
    }
  }, [retryTenantId])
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
  const showForm = connection.tenantId == null
  return (
    <div className="w-full space-y-4">
      <p>
        Status: <strong>{STATUS_LABEL[status]}</strong>
      </p>
      {connection.source != null ? <p>Source: {connection.source}</p> : null}
      {connection.tenantId != null ? (
        <p>
          Tenant ID: <span data-testid="noah-es-tenant-id">{connection.tenantId}</span>
        </p>
      ) : null}
      {connection.portalUrl != null ? (
        <p>
          <a
            href={connection.portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="noah-es-portal-url"
          >
            Open Noah portal
          </a>
        </p>
      ) : null}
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
      {status === 'pending_approval' ? (
        <p>Approve the connection in the Noah portal, then refresh the grant.</p>
      ) : null}
      {connection.lastFailure === 'client_credentials_rejected' ? (
        <p>HIMSA rejected the app credentials.</p>
      ) : null}
      {retryTenantId != null ? (
        <p>
          The last attempt did not finish. Submit this tenant ID again:{' '}
          <span data-testid="noah-es-retry-tenant-id">{retryTenantId}</span>
        </p>
      ) : null}
      {showForm ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault()
            onStart(tenantDraft)
          }}
        >
          <label htmlFor="noah-es-tenant-id-input">
            Tenant ID
            <Input
              id="noah-es-tenant-id-input"
              name="tenantId"
              value={tenantDraft}
              autoComplete="off"
              onChange={(event) => {
                setTenantDraft(event.target.value)
              }}
            />
          </label>
          <p>Find this in the Noah ES portal under My Account.</p>
          <Button type="submit" disabled={starting || tenantDraft.trim().length === 0}>
            Start connection
          </Button>
        </form>
      ) : null}
      {startError != null ? <p>{startError}</p> : null}
      {refreshError != null ? <p>{refreshError}</p> : null}
      <div className="flex gap-2">
        {status !== 'not_started' ? (
          <Button type="button" onClick={onRefresh} disabled={refreshing}>
            Refresh grant
          </Button>
        ) : null}
      </div>
    </div>
  )
}
