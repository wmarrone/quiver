import {
  useImportOrgBillingCsvMutation,
  useImportOrgNoahKbXmlMutation,
  useImportOrgPaymentsCsvMutation,
  useOrgEhrConnectionRuns,
} from '@/hooks/useOrgEhrConnection'
import type { OrgResponse, CdrIngestionRunSummary } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@quiver/core-ui/components/ui/collapsible'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { ChevronDown, Upload } from 'lucide-react'
import { useRef } from 'react'
import { toast } from 'sonner'
import { formatDateTime } from '@/lib/format'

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

function isFileImportRun(run: CdrIngestionRunSummary): boolean {
  if (run.importMechanismKey !== 'batch_file') return false
  if (run.noahKbImport != null) return true
  const { invoice, line_item, payment, noah_clinical } = run.countsSeenByKind
  return invoice > 0 || line_item > 0 || payment > 0 || noah_clinical > 0
}

function fileImportKindLabel(run: CdrIngestionRunSummary): string {
  if (run.noahKbImport != null) return 'NOAH KB export'
  const { invoice, line_item, payment, noah_clinical } = run.countsSeenByKind
  if (noah_clinical > 0 && invoice === 0 && line_item === 0 && payment === 0) {
    return 'NOAH KB export'
  }
  if (payment > 0 && invoice === 0 && line_item === 0) {
    return 'Payments CSV'
  }
  if (invoice > 0 || line_item > 0) {
    return 'Line items CSV'
  }
  return 'File import'
}

function formatFileImportResults(run: CdrIngestionRunSummary): string {
  if (run.fatal != null) return run.fatal
  if (run.status === 'running') return 'Import running…'

  const kb = run.noahKbImport
  if (kb != null) {
    const parts = [
      `${kb.patientsMatched}/${kb.patientsSeen} patients matched`,
      `${kb.measuresWritten} measures`,
      `${kb.actionsSeen} actions`,
    ]
    if (kb.patientsSkipped > 0) parts.push(`${kb.patientsSkipped} patients skipped`)
    if (kb.patientsAmbiguous > 0) parts.push(`${kb.patientsAmbiguous} ambiguous`)
    if (kb.patientsMissingDob > 0) parts.push(`${kb.patientsMissingDob} missing DOB`)
    if (kb.patientsEmpty > 0) parts.push(`${kb.patientsEmpty} empty`)
    if (kb.actionsSkipped > 0) parts.push(`${kb.actionsSkipped} actions skipped`)
    if (kb.decodeFailures > 0) parts.push(`${kb.decodeFailures} decode failures`)
    if (kb.contentDedupSkips > 0) parts.push(`${kb.contentDedupSkips} content dedup`)
    return parts.join(' · ')
  }

  const { invoice, line_item, payment } = run.countsSeenByKind
  if (payment > 0 && invoice === 0 && line_item === 0) {
    return `${payment} payment${payment === 1 ? '' : 's'}`
  }
  const parts: string[] = []
  if (invoice > 0) parts.push(`${invoice} invoice${invoice === 1 ? '' : 's'}`)
  if (line_item > 0) parts.push(`${line_item} line item${line_item === 1 ? '' : 's'}`)
  if (parts.length > 0) return parts.join(' · ')
  const { noah_clinical } = run.countsSeenByKind
  if (noah_clinical > 0) {
    const written = run.countsByKind.noah_clinical
    return `${written} measure${written === 1 ? '' : 's'} written · ${noah_clinical} actions`
  }
  return '—'
}

export function DataFileImportPanel({ org }: DataFileImportPanelProps) {
  const importBillingCsvMutation = useImportOrgBillingCsvMutation(org.slug)
  const importPaymentsCsvMutation = useImportOrgPaymentsCsvMutation(org.slug)
  const importNoahKbXmlMutation = useImportOrgNoahKbXmlMutation(org.slug)
  const runsQuery = useOrgEhrConnectionRuns(org.slug, org.ehrSystem != null)
  const billingCsvInputRef = useRef<HTMLInputElement>(null)
  const paymentsCsvInputRef = useRef<HTMLInputElement>(null)
  const noahKbXmlInputRef = useRef<HTMLInputElement>(null)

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

  async function handleNoahKbXmlSelected(file: File | undefined) {
    if (file == null) return
    try {
      const xmlText = await file.text()
      await importNoahKbXmlMutation.mutateAsync({ xmlText, fileName: file.name })
      toast.success('NOAH KB export import started')
    } catch {
      toast.error('Failed to import NOAH KB export')
    } finally {
      if (noahKbXmlInputRef.current != null) {
        noahKbXmlInputRef.current.value = ''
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
          NOAH KB stays here. Billing facts come from the nightly feed — use{' '}
          <strong>Import pending files now</strong> on the EHR connection when a drop is already
          here. These uploads use <code className="text-xs">batch_file</code> ingestion, separate
          from live EHR API sync.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        <div className="space-y-3 rounded-lg border p-4">
          <div className="space-y-1">
            <h3 className="text-sm font-medium">NOAH Knowledge Base export</h3>
            <p className="text-muted-foreground text-sm">
              Upload a practice-wide NOAH ES Knowledge Base XML export to bulk-hydrate clinical
              measures (audiograms, REMS, tympanometry, speech). Run a Suno patient sync first so
              patients can be matched. One XML file per upload (up to 50 MB). Fitting history is not
              imported in v1.
            </p>
          </div>
          <div>
            <input
              ref={noahKbXmlInputRef}
              type="file"
              accept=".xml,text/xml,application/xml"
              className="hidden"
              onChange={(e) => void handleNoahKbXmlSelected(e.target.files?.[0])}
            />
            <Button
              variant="outline"
              disabled={importNoahKbXmlMutation.isPending}
              onClick={() => noahKbXmlInputRef.current?.click()}
            >
              {importNoahKbXmlMutation.isPending ? (
                <Spinner className="mr-2 size-4" />
              ) : (
                <Upload className="mr-2 size-4" />
              )}
              Import NOAH KB export
            </Button>
          </div>
        </div>

        <Collapsible className="rounded-lg border">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
            >
              <div className="space-y-1">
                <span className="text-sm font-medium">Break-glass UI-report CSVs</span>
                <span className="text-muted-foreground block text-sm">
                  Suno Reports Line Items and Payments — recovery only, not the nightly path.
                </span>
              </div>
              <ChevronDown className="text-muted-foreground size-4 shrink-0 transition-transform [[data-state=open]_&]:rotate-180" />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-6 border-t px-4 py-4">
            <p className="text-muted-foreground text-sm">
              After a billing remap stamp these uploads cannot seed invoices, lines, or payments —
              they update existing rows. The Line Items stale-line sweep is for a full group export;
              do not treat it like tonight’s delta.
            </p>
            <div className="space-y-3">
              <div className="space-y-1">
                <h3 className="text-sm font-medium">Suno line items (billing)</h3>
                <p className="text-muted-foreground text-sm">
                  In Suno, open <strong>Reports → Sales → Line Items</strong>, turn off all report
                  filters, then download CSV and upload here. Patients must already exist; unknown
                  Patient IDs are skipped. Re-uploads dedupe unchanged invoices.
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
                    <Spinner className="mr-2 size-4" />
                  ) : (
                    <Upload className="mr-2 size-4" />
                  )}
                  Import billing CSV
                </Button>
              </div>
            </div>
            <div className="space-y-3">
              <div className="space-y-1">
                <h3 className="text-sm font-medium">Suno payments</h3>
                <p className="text-muted-foreground text-sm">
                  In Suno, open <strong>Reports → Payments</strong>. Enable filters for{' '}
                  <strong>Refunds</strong> and <strong>Credit Payments</strong>, include all columns
                  in the download, then upload CSV here. Import line items first for best invoice
                  and line-item linking.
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
                    <Spinner className="mr-2 size-4" />
                  ) : (
                    <Upload className="mr-2 size-4" />
                  )}
                  Import payments CSV
                </Button>
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>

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
                  <TableHead>File</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Results</TableHead>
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
                    <TableCell
                      className="text-muted-foreground max-w-[12rem] truncate text-xs"
                      title={run.sourceRef || undefined}
                    >
                      {run.sourceRef || '—'}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {formatDateTime(run.startedAt)}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {formatRunDuration(run.startedAt, run.finishedAt)}
                    </TableCell>
                    <TableCell className="text-muted-foreground max-w-md text-xs">
                      {formatFileImportResults(run)}
                    </TableCell>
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
