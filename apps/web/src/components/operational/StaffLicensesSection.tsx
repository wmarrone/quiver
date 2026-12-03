import { EmptyState } from '@/components/common/EmptyState'
import { formatDueLabel } from '@/components/operational/opsSignals'
import {
  severityBadgeVariant,
  staffLicenseTypeLabel,
} from '@/components/operational/staffLicenseDisplay'
import { StaffLicenseFormDialog } from '@/components/operational/StaffLicenseFormDialog'
import { useDeactivateStaffLicenseMutation } from '@/hooks/useStaff'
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
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { LICENSE_STATUS_BY_KEY, type StaffLicenseResponse } from '@quiver/types'
import { BadgeCheck, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

type StaffLicensesSectionProps = {
  userSlug: string
  fullName: string
  licenses: readonly StaffLicenseResponse[]
  showDeactivated: boolean
  onShowDeactivatedChange: (next: boolean) => void
}

export function StaffLicensesSection({
  userSlug,
  fullName,
  licenses,
  showDeactivated,
  onShowDeactivatedChange,
}: StaffLicensesSectionProps) {
  const [formOpen, setFormOpen] = useState(false)
  const [editLicense, setEditLicense] = useState<StaffLicenseResponse | null>(null)
  const [deactivateTarget, setDeactivateTarget] = useState<StaffLicenseResponse | null>(null)
  const deactivateMut = useDeactivateStaffLicenseMutation(userSlug)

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

  return (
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
              onCheckedChange={onShowDeactivatedChange}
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

      {licenses.length === 0 ? (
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
              {licenses.map((lic) => {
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

      <StaffLicenseFormDialog
        userSlug={userSlug}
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
