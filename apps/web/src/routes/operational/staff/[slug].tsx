import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { formatDueLabel } from '@/components/operational/opsSignals'
import { StaffLicenseFormDialog } from '@/components/operational/StaffLicenseFormDialog'
import {
  useDeactivateStaffLicenseMutation,
  useStaffProviderDetail,
  useUpdateStaffProfileMutation,
} from '@/hooks/useStaff'
import { formatDate } from '@/lib/format'
import { ApiError } from '@quiver/api-client'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@quiver/core-ui/components/ui/alert-dialog'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import {
  isValidNpi,
  LICENSE_STATUS_BY_KEY,
  NPI_INVALID_MESSAGE,
  STAFF_LICENSE_TYPE_BY_KEY,
  type LicenseSignalSeverity,
  type StaffLicenseResponse,
} from '@quiver/types'
import { ArrowLeft, BadgeCheck, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'

function severityBadgeVariant(
  severity: LicenseSignalSeverity | null,
): 'destructive' | 'secondary' | 'outline' {
  if (severity === 'critical') return 'destructive'
  if (severity === 'warning') return 'secondary'
  return 'outline'
}

function staffLicenseTypeLabel(key: string | null, unknownLabel: string | null): string {
  if (key != null) {
    return STAFF_LICENSE_TYPE_BY_KEY.get(key)?.name ?? key
  }
  return unknownLabel ?? 'Unknown'
}

export default function OperationalStaffDetailRoute() {
  const { userSlug } = useParams<{ userSlug: string }>()
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [npiInput, setNpiInput] = useState('')
  const [npiError, setNpiError] = useState<string | null>(null)
  const [duplicateNpiWarning, setDuplicateNpiWarning] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editLicense, setEditLicense] = useState<StaffLicenseResponse | null>(null)
  const [deactivateTarget, setDeactivateTarget] = useState<StaffLicenseResponse | null>(null)

  const detailQuery = useStaffProviderDetail(userSlug, { includeDeactivated: showDeactivated })
  const updateProfileMut = useUpdateStaffProfileMutation(userSlug ?? '')
  const deactivateMut = useDeactivateStaffLicenseMutation(userSlug ?? '')

  const detail = detailQuery.data

  useEffect(() => {
    if (detail != null) {
      setNpiInput(detail.npiNumber ?? '')
      setNpiError(null)
    }
  }, [detail])

  async function onSaveNpi(e: React.FormEvent) {
    e.preventDefault()
    if (userSlug == null) return
    setNpiError(null)
    setDuplicateNpiWarning(false)

    const trimmed = npiInput.trim()
    if (trimmed.length === 0) {
      setNpiError(NPI_INVALID_MESSAGE)
      return
    }
    if (!isValidNpi(trimmed)) {
      setNpiError(NPI_INVALID_MESSAGE)
      return
    }
    try {
      const res = await updateProfileMut.mutateAsync({ npiNumber: trimmed })
      setDuplicateNpiWarning(res.duplicateNpiWarning)
      toast.success('NPI saved.')
    } catch (err) {
      if (err instanceof ApiError) {
        setNpiError(err.detail ?? NPI_INVALID_MESSAGE)
        return
      }
      setNpiError('Could not save NPI.')
    }
  }

  async function onClearNpi() {
    if (userSlug == null) return
    setNpiError(null)
    setDuplicateNpiWarning(false)
    try {
      await updateProfileMut.mutateAsync({ npiNumber: null })
      setNpiInput('')
      toast.success('NPI cleared.')
    } catch (err) {
      if (err instanceof ApiError) {
        setNpiError(err.detail ?? 'Could not clear NPI.')
        return
      }
      setNpiError('Could not clear NPI.')
    }
  }

  async function onConfirmDeactivate() {
    if (deactivateTarget == null) return
    try {
      await deactivateMut.mutateAsync(deactivateTarget.slug)
      toast.success('State license deactivated.')
      setDeactivateTarget(null)
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        toast.error(err.detail ?? 'You do not have permission to deactivate this license.')
        return
      }
      toast.error('Could not deactivate license.')
    }
  }

  if (detailQuery.isLoading) {
    return (
      <div className="space-y-4" aria-label="Loading provider">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (detailQuery.isError) {
    return (
      <div className="space-y-4">
        <Button asChild variant="ghost" size="sm">
          <Link to="/operational/staff">
            <ArrowLeft className="mr-1.5 size-4" />
            Back to Staff
          </Link>
        </Button>
        <QueryError
          message="Could not load provider record."
          onRetry={() => void detailQuery.refetch()}
        />
      </div>
    )
  }

  if (detail == null) {
    return null
  }

  const fullName = `${detail.firstName} ${detail.lastName}`

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link to="/operational/staff">
            <ArrowLeft className="mr-1.5 size-4" />
            Back to Staff
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link to="/operational/licensure">Renewals queue</Link>
        </Button>
      </div>

      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{fullName}</h1>
        <div className="flex flex-wrap gap-2">
          {detail.practices.map((p) => (
            <Badge key={p.slug} variant="secondary">
              {p.name}
            </Badge>
          ))}
          {detail.locations.map((l) => (
            <Badge key={l.slug} variant="outline">
              {l.name}
            </Badge>
          ))}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">National Provider Identifier (NPI)</CardTitle>
          <CardDescription>
            10-digit CMS NPI number for this provider. Shared across practices where they practice.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void onSaveNpi(e)} className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="staff-npi-input">NPI number</Label>
              <Input
                id="staff-npi-input"
                inputMode="numeric"
                maxLength={10}
                placeholder="10-digit NPI"
                value={npiInput}
                onChange={(e) => {
                  setNpiInput(e.target.value)
                  if (npiError != null) setNpiError(null)
                }}
                className="w-52 font-mono"
              />
            </div>
            <Button type="submit" size="sm" disabled={updateProfileMut.isPending}>
              {updateProfileMut.isPending ? 'Saving…' : 'Save NPI'}
            </Button>
            {detail.npiNumber != null ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={updateProfileMut.isPending}
                onClick={() => void onClearNpi()}
              >
                Clear
              </Button>
            ) : null}
          </form>
          {npiError != null ? (
            <p className="text-destructive mt-2 text-sm" role="alert">
              {npiError}
            </p>
          ) : null}
          {duplicateNpiWarning ? (
            <p className="mt-2 text-sm text-amber-700 dark:text-amber-400" role="status">
              Another active provider in your scope shares this NPI. Both records have been saved.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">State licenses</h2>
            <p className="text-muted-foreground text-sm">
              State audiology and dispensing licenses held by {fullName}.
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Switch
                id="staff-show-deactivated"
                checked={showDeactivated}
                onCheckedChange={setShowDeactivated}
              />
              <Label htmlFor="staff-show-deactivated" className="text-sm font-normal">
                Show deactivated
              </Label>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEditLicense(null)
                setFormOpen(true)
              }}
            >
              <Plus className="mr-1.5 size-4" />
              Add license
            </Button>
          </div>
        </div>

        {detail.licenses.length === 0 ? (
          <EmptyState
            icon={BadgeCheck}
            title="No state licenses recorded"
            description="Add a state license to track expiration and renewal dates for this provider."
          />
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>State</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>License #</TableHead>
                  <TableHead>Issuing authority</TableHead>
                  <TableHead>Issued</TableHead>
                  <TableHead>Expires</TableHead>
                  <TableHead>Renews</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Due</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detail.licenses.map((lic) => {
                  const isDeactivated = lic.deactivatedAt != null
                  return (
                    <TableRow key={lic.slug} className={isDeactivated ? 'opacity-60' : undefined}>
                      <TableCell className="font-mono text-sm">{lic.state}</TableCell>
                      <TableCell>
                        {staffLicenseTypeLabel(lic.licenseType, lic.licenseTypeUnknown)}
                      </TableCell>
                      <TableCell className="font-mono text-sm">{lic.licenseNumber}</TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {lic.issuingAuthority ?? '—'}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {lic.issuedOn != null ? formatDate(lic.issuedOn) : '—'}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {lic.expiresOn != null ? formatDate(lic.expiresOn) : '—'}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {lic.renewsOn != null ? formatDate(lic.renewsOn) : '—'}
                      </TableCell>
                      <TableCell>
                        {isDeactivated ? (
                          <Badge variant="outline">Deactivated</Badge>
                        ) : (
                          <Badge variant="outline">
                            {LICENSE_STATUS_BY_KEY.get(lic.status)?.name ?? lic.status}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {!isDeactivated && lic.dueDate != null ? (
                          <Badge variant={severityBadgeVariant(lic.severity)}>
                            {formatDueLabel(lic.daysUntil, lic.dueDate)}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground text-sm">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {!isDeactivated ? (
                          <div className="flex justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Edit ${lic.state} license`}
                              onClick={() => {
                                setEditLicense(lic)
                                setFormOpen(true)
                              }}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Deactivate ${lic.state} license`}
                              onClick={() => setDeactivateTarget(lic)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <div className="space-y-3 border-t pt-6">
        <p className="text-muted-foreground text-sm">
          Uploaded license copies are scoped to your organization. Practices you share this provider
          with cannot see files uploaded by your organization.
        </p>
        <DocumentsPanel
          hostType="staff"
          hostSlug={detail.userSlug}
          hostLabel={fullName}
          inline
          defaultDocumentType="license"
          allowedDocumentTypes={['license']}
        />
      </div>

      <StaffLicenseFormDialog
        userSlug={detail.userSlug}
        license={editLicense}
        open={formOpen}
        onOpenChange={setFormOpen}
      />

      <AlertDialog
        open={deactivateTarget != null}
        onOpenChange={(open) => {
          if (!open) setDeactivateTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Deactivate {deactivateTarget?.state} license ({deactivateTarget?.licenseNumber})?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Deactivated licenses are hidden from default lists and the renewals queue. You can add
              a new active license for the same state and type afterward.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deactivateMut.isPending}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={deactivateMut.isPending}
              onClick={() => void onConfirmDeactivate()}
            >
              {deactivateMut.isPending ? 'Deactivating…' : 'Deactivate license'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
