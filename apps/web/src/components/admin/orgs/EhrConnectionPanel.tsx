import {
  useDeleteOrgEhrConnectionMutation,
  useOrgEhrConnection,
  useOrgEhrConnectionRuns,
  usePutOrgEhrConnectionMutation,
  useSyncOrgEhrConnectionMutation,
  useTestOrgEhrConnectionMutation,
} from '@/hooks/useOrgEhrConnection'
import type { OrgResponse } from '@quiver/types'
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

export function EhrConnectionPanel({ org }: EhrConnectionPanelProps) {
  const connectionQuery = useOrgEhrConnection(org.slug)
  const runsQuery = useOrgEhrConnectionRuns(org.slug, connectionQuery.data?.bearerTokenConfigured)
  const putMutation = usePutOrgEhrConnectionMutation(org.slug)
  const deleteMutation = useDeleteOrgEhrConnectionMutation(org.slug)
  const testMutation = useTestOrgEhrConnectionMutation(org.slug)
  const syncMutation = useSyncOrgEhrConnectionMutation(org.slug)

  const [tokenDialogOpen, setTokenDialogOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [bearerToken, setBearerToken] = useState('')

  if (org.ehrSystem == null) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>EHR connection</CardTitle>
          <CardDescription>
            Configure EHR system and practice ID on this organization before connecting an API
            token.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  if (connectionQuery.isLoading) {
    return <Skeleton className="h-48 w-full" />
  }

  const connection = connectionQuery.data
  const running = runsQuery.data?.items.some((r) => r.status === 'running') ?? false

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

  return (
    <Card>
      <CardHeader>
        <CardTitle>EHR connection</CardTitle>
        <CardDescription>Suno API bearer token and sync status for this practice.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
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
            <Badge variant={connection.lastTest.status === 'success' ? 'default' : 'destructive'}>
              {connection.lastTest.status}
            </Badge>{' '}
            {new Date(connection.lastTest.at).toLocaleString()}
          </p>
        ) : null}

        {connection?.lastSync != null ? (
          <p className="text-muted-foreground text-sm">
            Last sync:{' '}
            <Badge variant={connection.lastSync.status === 'succeeded' ? 'default' : 'secondary'}>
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
            {testMutation.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Test connection
          </Button>
          <Button
            disabled={!connection?.bearerTokenConfigured || running || syncMutation.isPending}
            onClick={() => void handleSync()}
          >
            {syncMutation.isPending || running ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : null}
            Run sync now
          </Button>
          {connection?.bearerTokenConfigured ? (
            <Button variant="destructive" onClick={() => setDeleteDialogOpen(true)}>
              Delete connection
            </Button>
          ) : null}
        </div>

        {runsQuery.data != null && runsQuery.data.items.length > 0 ? (
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Recent sync runs</h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Status</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead>Counts</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runsQuery.data.items.map((run) => (
                  <TableRow key={run.slug}>
                    <TableCell>
                      <Badge variant={run.status === 'running' ? 'secondary' : 'outline'}>
                        {run.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {new Date(run.startedAt).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-xs">{formatCounts(run.countsByKind)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </CardContent>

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
    </Card>
  )
}
