import { AuthDomainMembershipsPanel } from '@/components/admin/authDomains/AuthDomainMembershipsPanel'
import { AuthDomainUsersPanel } from '@/components/admin/authDomains/AuthDomainUsersPanel'
import { AuthDomainDeleteDialog } from '@/components/admin/authDomains/AuthDomainDeleteDialog'
import { AuthDomainEditDialog } from '@/components/admin/authDomains/AuthDomainEditDialog'
import { DnsVerificationStep } from '@/components/admin/authDomains/DnsVerificationStep'
import { FederatedOidcSetupGuide } from '@/components/admin/authDomains/FederatedOidcSetupGuide'
import { ImpersonationOnlyBadge } from '@/components/admin/authDomains/ImpersonationOnlyBadge'
import { SyncStatusBadge } from '@/components/admin/authDomains/SyncStatusBadge'
import { PROVIDER_OPTIONS } from '@/lib/authDomainProviders'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { AuthDomainReconcileResponse, AuthDomainResponse, OrgResponse } from '@quiver/types'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

export type AuthDomainDetailPanelProps = {
  authDomain: AuthDomainResponse
  /** Org row for the overview "Organization" field (link on full page, plain text when embedded on that org). */
  organization: OrgResponse | null | undefined
  /** Full org list for co-tenant membership management. */
  orgDirectory?: OrgResponse[]
  variant: 'page' | 'embedded'
  onDeleted: () => void
}

/**
 * Full auth-domain admin surface (DNS verify, overview, provider config, edit/delete/reconcile).
 * Used on the dedicated auth-domain route and inlined on the org detail page.
 */
export function AuthDomainDetailPanel({
  authDomain,
  organization,
  orgDirectory = [],
  variant,
  onDeleted,
}: AuthDomainDetailPanelProps) {
  const client = useApiClient()
  const qc = useQueryClient()
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [reconcileOpen, setReconcileOpen] = useState(false)
  const [reconcileResult, setReconcileResult] = useState<AuthDomainReconcileResponse | null>(null)

  const reconcileMut = useMutation({
    mutationFn: () => client.authDomains.reconcile(),
    onSuccess: async (result) => {
      setReconcileResult(result)
      setReconcileOpen(true)
      await qc.invalidateQueries({ queryKey: ['auth-domains'] })
      await qc.invalidateQueries({ queryKey: ['auth-domain', authDomain.slug] })
    },
    onError: () => {
      toast.error('Reconcile request failed.')
    },
  })

  const providerLabel =
    PROVIDER_OPTIONS.find((p) => p.code === authDomain.providerType)?.label ??
    authDomain.providerType
  const verified = authDomain.verifiedAt != null

  const heading = (
    <div className="flex flex-wrap items-center justify-between gap-4" data-slug={authDomain.slug}>
      <div className="space-y-1">
        {variant === 'page' ? (
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
            {authDomain.domain}
            <SyncStatusBadge status={authDomain.syncStatus} />
            {authDomain.impersonationOnly ? <ImpersonationOnlyBadge /> : null}
          </h1>
        ) : (
          <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
            {authDomain.domain}
            <SyncStatusBadge status={authDomain.syncStatus} />
            {authDomain.impersonationOnly ? <ImpersonationOnlyBadge /> : null}
          </h2>
        )}
        {variant === 'embedded' ? (
          <p className="text-muted-foreground text-xs">
            <Link
              to={`/admin/auth-domains/${encodeURIComponent(authDomain.slug)}`}
              className="text-primary underline-offset-4 hover:underline"
            >
              Open dedicated view
            </Link>
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() => reconcileMut.mutate()}
          disabled={reconcileMut.isPending}
        >
          {reconcileMut.isPending ? 'Reconciling…' : 'Reconcile'}
        </Button>
        <Button type="button" variant="outline" onClick={() => setEditOpen(true)}>
          Edit
        </Button>
        <Button type="button" variant="destructive" onClick={() => setDeleteOpen(true)}>
          Delete
        </Button>
      </div>
    </div>
  )

  return (
    <div className="flex w-full flex-col gap-6">
      {variant === 'page' ? (
        <div>
          <Button type="button" variant="ghost" size="sm" className="-ml-2 mb-2" asChild>
            <Link to="/admin/auth-domains">← Auth domains</Link>
          </Button>
          {heading}
        </div>
      ) : (
        heading
      )}

      {authDomain.impersonationOnly ? (
        <p className="text-muted-foreground text-sm">
          Impersonation-only domain — users can be pre-provisioned and impersonated; sign-in is not
          available.
        </p>
      ) : null}

      {authDomain.verificationRecord != null && !authDomain.impersonationOnly ? (
        <Card>
          <CardHeader>
            <CardTitle>Verify Domain Ownership</CardTitle>
          </CardHeader>
          <CardContent>
            <DnsVerificationStep
              authDomain={authDomain}
              verificationRecord={authDomain.verificationRecord}
              onVerified={() => {
                /* react-query invalidation in DnsVerificationStep refetches */
              }}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Overview</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <div className="text-muted-foreground">Organization</div>
            <div className="font-medium">
              {organization != null ? (
                variant === 'page' ? (
                  <Link
                    to={`/admin/orgs/${encodeURIComponent(organization.slug)}`}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    {organization.name}
                  </Link>
                ) : (
                  <span>{organization.name}</span>
                )
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">Provider type</div>
            <div className="font-medium">{providerLabel}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Verification</div>
            <div>
              {verified ? (
                <Badge variant="secondary">Verified</Badge>
              ) : (
                <Badge variant="outline">Pending</Badge>
              )}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">Cognito IdP name</div>
            <div className="font-mono text-sm">{authDomain.cognitoIdpName ?? '—'}</div>
          </div>
          {authDomain.providerType === 'cognito_native' ? (
            <div>
              <div className="text-muted-foreground">Email OTP sign-in</div>
              <div>{authDomain.emailOtpLoginEnabled ? 'Enabled' : 'Disabled'}</div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {orgDirectory.length > 0 ? (
        <AuthDomainMembershipsPanel authDomain={authDomain} orgDirectory={orgDirectory} />
      ) : null}

      <AuthDomainUsersPanel authDomainSlug={authDomain.slug} />

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <CardTitle>Provider Configuration</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {authDomain.providerType === 'microsoft_entra' ||
          authDomain.providerType === 'google_workspace' ? (
            <FederatedOidcSetupGuide
              providerType={authDomain.providerType as 'microsoft_entra' | 'google_workspace'}
            />
          ) : null}
          <ProviderConfigDisplay authDomain={authDomain} />
        </CardContent>
      </Card>

      <AuthDomainEditDialog authDomain={authDomain} open={editOpen} onOpenChange={setEditOpen} />
      <AuthDomainDeleteDialog
        authDomain={authDomain}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onDeleted={onDeleted}
      />

      <Dialog open={reconcileOpen} onOpenChange={setReconcileOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Reconcile result</DialogTitle>
            <DialogDescription>
              Re-attaches federated IdPs on the Cognito app client when needed, then reports
              remaining drift.
            </DialogDescription>
          </DialogHeader>
          {reconcileResult == null ? (
            <p className="text-muted-foreground text-sm">No data.</p>
          ) : (
            <div className="space-y-4 text-sm">
              {reconcileResult.repaired.length > 0 ? (
                <div className="space-y-2">
                  <h4 className="font-medium">Re-attached on app client</h4>
                  <ul className="divide-y rounded-md border">
                    {reconcileResult.repaired.map((r, i) => (
                      <li
                        key={`${r.slug}-${r.cognitoIdpName}-${i}`}
                        className="p-3 font-mono text-xs"
                        data-slug={r.slug}
                      >
                        {r.cognitoIdpName}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {reconcileResult.errors.length > 0 ? (
                <div className="space-y-2">
                  <h4 className="text-destructive font-medium">Repair errors</h4>
                  <ul className="border-destructive/30 divide-y rounded-md border">
                    {reconcileResult.errors.map((e) => (
                      <li
                        key={`${e.slug}-${e.cognitoIdpName}`}
                        className="space-y-1 p-3"
                        data-slug={e.slug}
                      >
                        <div className="font-mono text-xs">{e.cognitoIdpName}</div>
                        <div className="text-muted-foreground">{e.message}</div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {reconcileResult.drift.length === 0 ? (
                <p>No remaining drift detected.</p>
              ) : (
                <div className="space-y-2">
                  <h4 className="font-medium">Remaining drift</h4>
                  <ul className="divide-y rounded-md border">
                    {reconcileResult.drift.map((d) => (
                      <li
                        key={`${d.authDomainId}-${d.issue}`}
                        className="space-y-1 p-3"
                        data-slug={d.slug}
                      >
                        <div>
                          <Badge variant="outline" className="mr-2">
                            {d.syncStatus}
                          </Badge>
                          <span className="text-muted-foreground">
                            {d.cognitoIdpName ?? 'no Cognito IdP'}
                          </span>
                        </div>
                        <div>{d.issue}</div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function ProviderConfigDisplay({ authDomain }: { authDomain: AuthDomainResponse }) {
  const cfg = authDomain.providerConfig
  const keys = Object.keys(cfg).filter((k) => k !== 'client_secret')
  if (authDomain.providerType === 'cognito_native' || keys.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No identity provider configuration. Sign-in uses the user pool's built-in directory.
      </p>
    )
  }
  return (
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      {keys.map((k) => (
        <div key={k}>
          <dt className="text-muted-foreground text-xs uppercase tracking-wide">{k}</dt>
          <dd className="break-all font-mono text-xs">
            {typeof cfg[k] === 'string' ? (cfg[k] as string) : JSON.stringify(cfg[k])}
          </dd>
        </div>
      ))}
      <div>
        <dt className="text-muted-foreground text-xs uppercase tracking-wide">client_secret</dt>
        <dd className="font-mono text-xs">•••• (stored encrypted; never displayed)</dd>
      </div>
    </dl>
  )
}
