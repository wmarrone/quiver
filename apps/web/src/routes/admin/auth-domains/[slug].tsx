import { AuthDomainDeleteDialog } from '@/components/admin/authDomains/AuthDomainDeleteDialog'
import { AuthDomainEditDialog } from '@/components/admin/authDomains/AuthDomainEditDialog'
import { DnsVerificationStep } from '@/components/admin/authDomains/DnsVerificationStep'
import { PROVIDER_OPTIONS } from '@/lib/authDomainProviders'
import { SyncStatusBadge } from '@/components/admin/authDomains/SyncStatusBadge'
import { useAuthDomain } from '@/hooks/useAuthDomain'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { AuthDomainReconcileResponse, AuthDomainResponse, OrgResponse } from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'

export default function AdminAuthDomainDetailRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : undefined
  const domainQuery = useAuthDomain(slug)
  const navigate = useNavigate()

  if (domainQuery.isLoading || slug == null) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (domainQuery.isError || domainQuery.data == null) {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-8">
        <p className="text-destructive text-sm" role="alert">
          Auth domain not found or you do not have access.
        </p>
        <Button type="button" variant="outline" asChild>
          <Link to="/admin/auth-domains">Back to auth domains</Link>
        </Button>
      </div>
    )
  }

  return (
    <AuthDomainDetail
      authDomain={domainQuery.data}
      onDeleted={() => navigate('/admin/auth-domains')}
    />
  )
}

function AuthDomainDetail({
  authDomain,
  onDeleted,
}: {
  authDomain: AuthDomainResponse
  onDeleted: () => void
}) {
  const client = useApiClient()
  const qc = useQueryClient()
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [reconcileOpen, setReconcileOpen] = useState(false)
  const [reconcileResult, setReconcileResult] = useState<AuthDomainReconcileResponse | null>(null)

  const orgQuery = useQuery({
    queryKey: ['orgs', 'directory', { includeDeactivated: true }],
    queryFn: () => client.orgs.list({ includeDeactivated: true }),
    staleTime: 30_000,
  })
  const org: OrgResponse | undefined = (orgQuery.data ?? []).find((o) => o.id === authDomain.orgId)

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

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div>
        <Button type="button" variant="ghost" size="sm" className="-ml-2 mb-2" asChild>
          <Link to="/admin/auth-domains">← Auth domains</Link>
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
              {authDomain.domain}
              <SyncStatusBadge status={authDomain.syncStatus} />
            </h1>
            <p className="text-muted-foreground font-mono text-sm">{authDomain.slug}</p>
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
      </div>

      {authDomain.verificationRecord != null ? (
        <Card>
          <CardHeader>
            <CardTitle>Verify domain ownership</CardTitle>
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
              {org != null ? (
                <Link
                  to={`/admin/orgs/${encodeURIComponent(org.slug)}`}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {org.name}
                </Link>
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <CardTitle>Provider configuration</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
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
              Compares all auth-domain rows against Cognito identity providers and reports drift.
            </DialogDescription>
          </DialogHeader>
          {reconcileResult == null ? (
            <p className="text-muted-foreground text-sm">No data.</p>
          ) : reconcileResult.drift.length === 0 ? (
            <p className="text-sm">No drift detected.</p>
          ) : (
            <ul className="divide-y rounded-md border text-sm">
              {reconcileResult.drift.map((d) => (
                <li key={d.authDomainId} className="space-y-1 p-3">
                  <div className="font-mono text-xs">{d.slug}</div>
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
        <dd className="font-mono text-xs">•••• (managed in AWS Secrets Manager)</dd>
      </div>
    </dl>
  )
}
