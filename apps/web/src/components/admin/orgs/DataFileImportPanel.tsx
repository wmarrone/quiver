import {
  useImportOrgBillingCsvMutation,
  useImportOrgPaymentsCsvMutation,
  useOrgEhrConnectionRuns,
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
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Loader2, Upload } from 'lucide-react'
import { useRef } from 'react'
import { toast } from 'sonner'

type DataFileImportPanelProps = {
  org: OrgResponse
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

function isFileImportRun(run: {
  importMechanismKey: string
  countsSeenByKind: { invoice: number; line_item: number; payment: number }
}): boolean {
  return (
    run.importMechanismKey === 'batch_file' &&
    (run.countsSeenByKind.invoice > 0 ||
      run.countsSeenByKind.line_item > 0 ||
      run.countsSeenByKind.payment > 0)
  )
}

function fileImportKindLabel(run: {
  countsSeenByKind: { invoice: number; line_item: number; payment: number }
}): string {
  const { invoice, line_item, payment } = run.countsSeenByKind
  if (payment > 0 && invoice === 0 && line_item === 0) {
    return 'Payments CSV'
  }
  if (invoice > 0 || line_item > 0) {
    return 'Line items CSV'
  }
  return 'File import'
}

export function DataFileImportPanel({ org }: DataFileImportPanelProps) {
  const importBillingCsvMutation = useImportOrgBillingCsvMutation(org.slug)
  const importPaymentsCsvMutation = useImportOrgPaymentsCsvMutation(org.slug)
  const runsQuery = useOrgEhrConnectionRuns(org.slug, org.ehrSystem != null)
  const billingCsvInputRef = useRef<HTMLInputElement>(null)
  const paymentsCsvInputRef = useRef<HTMLInputElement>(null)

  const fileImportRuns = runsQuery.data?.items.filter(isFileImportRun).slice(0, 10) ?? []
  const importRunning = runsQuery.data?.items.some((r) => r.status === 'running') ?? false

  async function handleBillingCsvSelected(file: File | undefined) {
    if (file == null) return
    try {
      const csvText = await file.text()
      await importBillingCsvMutation.mutateAsync({ csvText, fileName: file.name })
      toast.success('Billing CSV import started')
    } catch {
      toast.error('Failed to import billing CSV')
    } finally {
      if (billingCsvInputRef.current != null) {
        billingCsvInputRef.current.value = ''
      }
    }
  }

  async function handlePaymentsCsvSelected(file: File | undefined) {
    if (file == null) return
    try {
      const csvText = await file.text()
      await importPaymentsCsvMutation.mutateAsync({ csvText, fileName: file.name })
      toast.success('Payments CSV import started')
    } catch {
      toast.error('Failed to import payments CSV')
    } finally {
      if (paymentsCsvInputRef.current != null) {
        paymentsCsvInputRef.current.value = ''
      }
    }
  }

  if (org.ehrSystem == null) {
    return null
  }

  return (
    <Card id="org-data-file-imports" className="scroll-mt-4">
      <CardHeader>
        <CardTitle>Data file imports</CardTitle>
        <CardDescription>
          Upload exported files into the clinical data repository. These imports use{' '}
          <code className="text-xs">batch_file</code> ingestion — separate from live EHR API sync.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        <div className="space-y-3 rounded-lg border p-4">
          <div className="space-y-1">
            <h3 className="text-sm font-medium">Suno line items (billing)</h3>
            <p className="text-muted-foreground text-sm">
              In Suno, open <strong>Reports → Sales → Line Items</strong>, turn off all report
              filters, then download CSV and upload here. Patients must be synced via EHR connection
              first; unknown Patient IDs are skipped. Re-uploads dedupe unchanged invoices.
            </p>
          </div>
          <div>
            <input
              ref={billingCsvInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void handleBillingCsvSelected(e.target.files?.[0])}
            />
            <Button
              variant="outline"
              disabled={importBillingCsvMutation.isPending}
              onClick={() => billingCsvInputRef.current?.click()}
            >
              {importBillingCsvMutation.isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : (
                <Upload className="mr-2 size-4" />
              )}
              Import billing CSV
            </Button>
          </div>
        </div>

        <div className="space-y-3 rounded-lg border p-4">
          <div className="space-y-1">
            <h3 className="text-sm font-medium">Suno payments</h3>
            <p className="text-muted-foreground text-sm">
              In Suno, open <strong>Reports → Payments</strong>. Enable filters for{' '}
              <strong>Refunds</strong> and <strong>Credit Payments</strong>, include all columns in
              the download, then upload CSV here. Import line items first for best invoice and
              line-item linking.
            </p>
          </div>
          <div>
            <input
              ref={paymentsCsvInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void handlePaymentsCsvSelected(e.target.files?.[0])}
            />
            <Button
              variant="outline"
              disabled={importPaymentsCsvMutation.isPending}
              onClick={() => paymentsCsvInputRef.current?.click()}
            >
              {importPaymentsCsvMutation.isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : (
                <Upload className="mr-2 size-4" />
              )}
              Import payments CSV
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-medium">Recent file imports</h3>
          {runsQuery.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : fileImportRuns.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Status</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Invoices</TableHead>
                  <TableHead>Line items</TableHead>
                  <TableHead>Payments</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fileImportRuns.map((run) => (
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
                    <TableCell className="text-sm">{fileImportKindLabel(run)}</TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {new Date(run.startedAt).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {formatRunDuration(run.startedAt, run.finishedAt)}
                    </TableCell>
                    <TableCell className="text-xs">{run.countsSeenByKind.invoice}</TableCell>
                    <TableCell className="text-xs">{run.countsSeenByKind.line_item}</TableCell>
                    <TableCell className="text-xs">{run.countsSeenByKind.payment}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-muted-foreground text-sm">
              No file imports yet.{importRunning ? ' An import is in progress.' : ''}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
