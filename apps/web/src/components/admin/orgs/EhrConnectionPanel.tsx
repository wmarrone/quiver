import {
  useDeleteOrgEhrConnectionMutation,
  useOrgEhrConnection,
  useOrgEhrConnectionRuns,
  usePutOrgEhrConnectionMutation,
  useSyncOrgEhrConnectionMutation,
  useTestOrgEhrConnectionMutation,
} from '@/hooks/useOrgEhrConnection'
import { EhrBindingDialog } from '@/components/admin/orgs/EhrBindingDialog'
import type { OrgResponse } from '@quiver/types'
import { EHR_SYSTEM_BY_CODE } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

type EhrConnectionPanelProps = {
  org: OrgResponse
}

function formatCounts(counts: {
  clinic: number
  ehr_user: number
  patient: number
  patient_policy: number
}): string {
  return `${counts.clinic} clinics, ${counts.ehr_user} users, ${counts.patient} patients, ${counts.patient_policy} policies`
}

function formatRunDuration(startedAt: string, finishedAt: string | null): string {
  const startMs = Date.parse(startedAt)
  if (!Number.isFinite(startMs)) return '—'
  const endMs =
    finishedAt != null && Number.isFinite(Date.parse(finishedAt))
      ? Date.parse(finishedAt)
      : Date.now()
  const totalSeconds = Math.max(0, Math.floor((endMs - startMs) / 1000))
  if (totalSeconds < 60) return `${totalSeconds}s`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
  }
  const hours = Math.floor(minutes / 60)
  const remMinutes = minutes % 60
  return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`
}

export function EhrConnectionPanel({ org }: EhrConnectionPanelProps) {
  const connectionQuery = useOrgEhrConnection(org.slug, org.ehrSystem != null)
  const runsQuery = useOrgEhrConnectionRuns(
    org.slug,
    org.ehrSystem != null && connectionQuery.data?.bearerTokenConfigured,
  )
  const putMutation = usePutOrgEhrConnectionMutation(org.slug)
  const deleteMutation = useDeleteOrgEhrConnectionMutation(org.slug)
  const testMutation = useTestOrgEhrConnectionMutation(org.slug)
  const syncMutation = useSyncOrgEhrConnectionMutation(org.slug)

  const [bindingDialogOpen, setBindingDialogOpen] = useState(false)
  const [tokenDialogOpen, setTokenDialogOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [bearerToken, setBearerToken] = useState('')

  const bound = org.ehrSystem != null
  const connection = connectionQuery.data
  const running = runsQuery.data?.items.some((r) => r.status === 'running') ?? false
  const showConnectionLoading = bound && connectionQuery.isLoading

  async function handleSaveToken() {
    if (bearerToken.length < 16) {
      toast.error('Bearer token must be at least 16 characters')
      return
    }
    try {
      await putMutation.mutateAsync({ bearerToken })
      toast.success('Bearer token saved')
      setBearerToken('')
      setTokenDialogOpen(false)
    } catch {
      toast.error('Failed to save bearer token')
    }
  }

  async function handleTest() {
    try {
      const result = await testMutation.mutateAsync()
      toast.success(`Connected to practice ${result.practice.id}`)
    } catch {
      toast.error('Connection test failed')
    }
  }

  async function handleSync() {
    try {
      await syncMutation.mutateAsync()
      toast.success('Sync started')
    } catch {
      toast.error('Failed to start sync')
    }
  }

  async function handleDelete() {
    try {
      await deleteMutation.mutateAsync()
      toast.success('EHR connection removed')
      setDeleteDialogOpen(false)
    } catch {
      toast.error('Failed to remove connection')
    }
  }

  const showSyncSection = bound && !showConnectionLoading

  return (
    <>
      <div className="flex flex-col gap-8">
        <Card id="org-ehr-connection" className="scroll-mt-4">
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div className="space-y-1">
              <CardTitle>EHR connection</CardTitle>
              <CardDescription>
                {bound
                  ? 'EHR tenant binding and API bearer token for this practice.'
                  : 'Bind this practice to an EHR, then add an API bearer token to sync clinical data.'}
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => setBindingDialogOpen(true)}>
              {bound ? 'Edit binding' : 'Configure binding'}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">EHR system</dt>
                <dd className="font-medium">
                  {bound ? (EHR_SYSTEM_BY_CODE.get(org.ehrSystem!)?.name ?? 'Unknown') : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">EHR Practice ID</dt>
                <dd className="font-medium">{org.ehrPracticeId ?? '—'}</dd>
              </div>
            </dl>

            {!bound ? (
              <p className="text-muted-foreground text-sm">
                Configure binding to set the EHR Practice ID, then add a bearer token below.
              </p>
            ) : showConnectionLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground text-sm">Token:</span>
                  {connection?.bearerTokenConfigured && connection.bearerTokenPreview != null ? (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Badge variant="secondary" className="font-mono">
                            {connection.bearerTokenPreview}
                          </Badge>
                        </TooltipTrigger>
                        <TooltipContent>
                          Showing the first and last 4 characters of the stored token.
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  ) : (
                    <Badge variant="outline">Not configured</Badge>
                  )}
                  {connection?.bearerTokenRotatedAt != null ? (
                    <span className="text-muted-foreground text-xs">
                      rotated {new Date(connection.bearerTokenRotatedAt).toLocaleString()}
                    </span>
                  ) : null}
                </div>

                {connection?.lastTest != null ? (
                  <p className="text-muted-foreground text-sm">
                    Last test:{' '}
                    <Badge
                      variant={connection.lastTest.status === 'success' ? 'default' : 'destructive'}
                    >
                      {connection.lastTest.status}
                    </Badge>{' '}
                    {new Date(connection.lastTest.at).toLocaleString()}
                  </p>
                ) : null}

                {connection?.lastSync != null ? (
                  <p className="text-muted-foreground text-sm">
                    Last sync:{' '}
                    <Badge
                      variant={connection.lastSync.status === 'succeeded' ? 'default' : 'secondary'}
                    >
                      {connection.lastSync.status}
                    </Badge>{' '}
                    ({formatCounts(connection.lastSync.countsByKind)}){' '}
                    {new Date(connection.lastSync.at).toLocaleString()}
                  </p>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setTokenDialogOpen(true)}>
                    {connection?.bearerTokenConfigured ? 'Rotate bearer token' : 'Set bearer token'}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!connection?.bearerTokenConfigured || testMutation.isPending}
                    onClick={() => void handleTest()}
                  >
                    {testMutation.isPending ? (
                      <Loader2 className="mr-2 size-4 animate-spin" />
                    ) : null}
                    Test connection
                  </Button>
                  {connection?.bearerTokenConfigured ? (
                    <Button variant="destructive" onClick={() => setDeleteDialogOpen(true)}>
                      Delete connection
                    </Button>
                  ) : null}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {showSyncSection ? (
          <Card id="org-ehr-sync-runs" className="scroll-mt-4">
            <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
              <div className="space-y-1">
                <CardTitle>Recent EHR Sync Runs</CardTitle>
                <CardDescription>
                  On-demand harvest from Suno (clinics, staff, patients, insurance policies). The
                  table refreshes every 2 seconds while a run is in progress.
                </CardDescription>
              </div>
              <Button
                size="sm"
                disabled={!connection?.bearerTokenConfigured || running || syncMutation.isPending}
                onClick={() => void handleSync()}
              >
                {syncMutation.isPending || running ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : null}
                Run sync now
              </Button>
            </CardHeader>
            <CardContent>
              {!connection?.bearerTokenConfigured ? (
                <p className="text-muted-foreground text-sm">
                  Set a bearer token on the EHR connection above before running a sync.
                </p>
              ) : runsQuery.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : runsQuery.data != null && runsQuery.data.items.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Status</TableHead>
                      <TableHead>Started</TableHead>
                      <TableHead>Duration</TableHead>
                      <TableHead>Counts</TableHead>
                      <TableHead>Errors</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {runsQuery.data.items.map((run) => (
                      <TableRow key={run.slug}>
                        <TableCell>
                          <Badge
                            variant={
                              run.status === 'running'
                                ? 'secondary'
                                : run.status === 'partial'
                                  ? 'destructive'
                                  : 'outline'
                            }
                          >
                            {run.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs">
                          {new Date(run.startedAt).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs">
                          {formatRunDuration(run.startedAt, run.finishedAt)}
                        </TableCell>
                        <TableCell className="text-xs">{formatCounts(run.countsByKind)}</TableCell>
                        <TableCell className="max-w-md text-xs">
                          {run.kindErrors.length > 0 ? (
                            <ul className="text-destructive list-disc pl-4">
                              {run.kindErrors.map((err) => (
                                <li key={`${run.slug}-${err.kind}`} className="space-y-0.5">
                                  <div>
                                    <span className="font-medium">{err.kind}:</span> {err.error}
                                  </div>
                                  {err.requestUrl != null ? (
                                    <div className="text-muted-foreground font-mono">
                                      {err.requestUrl}
                                      {err.requestParams != null &&
                                      Object.keys(err.requestParams).length > 0
                                        ? ` ?${new URLSearchParams(err.requestParams).toString()}`
                                        : ''}
                                    </div>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-muted-foreground text-sm">No sync runs yet.</p>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <EhrBindingDialog org={org} open={bindingDialogOpen} onOpenChange={setBindingDialogOpen} />

      <Dialog open={tokenDialogOpen} onOpenChange={setTokenDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {connection?.bearerTokenConfigured ? 'Rotate' : 'Set'} bearer token
            </DialogTitle>
            <DialogDescription>
              Stored encrypted in AWS Secrets Manager. Never displayed back. Only the first 4 and
              last 4 characters are stored for identification.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="bearer-token">Bearer token</Label>
            <Input
              id="bearer-token"
              type="password"
              minLength={16}
              value={bearerToken}
              onChange={(e) => setBearerToken(e.target.value)}
              autoComplete="off"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTokenDialogOpen(false)}>
              Cancel
            </Button>
            <Button disabled={putMutation.isPending} onClick={() => void handleSaveToken()}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete EHR connection?</DialogTitle>
            <DialogDescription>
              Removes the stored bearer token and connection record. Sync history remains in the
              database.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => void handleDelete()}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
