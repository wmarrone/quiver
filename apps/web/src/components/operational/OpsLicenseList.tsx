import { EmptyState } from '@/components/common/EmptyState'
import { DeactivateOpsLicenseDialog } from '@/components/operational/DeactivateOpsLicenseDialog'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import {
  licenseMatchesOpsContext,
  type OpsListContext,
} from '@/components/operational/opsListContext'
import { OpsLicenseForm } from '@/components/operational/OpsLicenseForm'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import type { OpsLicenseResponse } from '@quiver/types'
import { LICENSE_STATUS_BY_KEY, LICENSE_TYPE_BY_KEY, OPS_SCOPE_BY_KEY } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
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
import { BadgeCheck } from 'lucide-react'
import { useMemo, useState } from 'react'

type OpsLicenseListProps = {
  context?: OpsListContext
}

export function OpsLicenseList({ context }: OpsLicenseListProps = {}) {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editLicense, setEditLicense] = useState<OpsLicenseResponse | null>(null)
  const [deactivateItem, setDeactivateItem] = useState<OpsLicenseResponse | null>(null)
  const [docsHost, setDocsHost] = useState<OpsLicenseResponse | null>(null)
  const [credsHost, setCredsHost] = useState<OpsLicenseResponse | null>(null)
  const hideOwner = context?.practiceSlug != null || context?.locationSlug != null

  const listQuery = useOpsLicensesList({ includeDeactivated: showDeactivated })
  const rows = useMemo(() => {
    const data = (listQuery.data ?? []).filter((l) =>
      context != null ? licenseMatchesOpsContext(l, context) : true,
    )
    return [...data].sort((a, b) => {
      const ownerA = a.scope === 'network' ? 'Network-wide' : a.ownerName
      const ownerB = b.scope === 'network' ? 'Network-wide' : b.ownerName
      const byOwner = ownerA.localeCompare(ownerB)
      if (byOwner !== 0) return byOwner
      return a.slug.localeCompare(b.slug)
    })
  }, [listQuery.data, context])

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (listQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load licenses.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex items-center gap-2 pb-2">
          <Switch
            id="show-deactivated-licenses"
            checked={showDeactivated}
            onCheckedChange={setShowDeactivated}
          />
          <Label htmlFor="show-deactivated-licenses" className="cursor-pointer text-sm font-normal">
            Load deactivated
          </Label>
        </div>
        <Button
          type="button"
          onClick={() => {
            setEditLicense(null)
            setFormOpen(true)
          }}
        >
          Add license
        </Button>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={BadgeCheck}
          title="No licenses yet"
          description="Add business operating permits, sales-tax registrations, occupancy certificates, and related licenses."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Type</TableHead>
              <TableHead>Number</TableHead>
              {!hideOwner ? <TableHead>Owner</TableHead> : null}
              <TableHead>Scope</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Active</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((l) => (
              <TableRow key={l.slug}>
                <TableCell className="font-medium">
                  {LICENSE_TYPE_BY_KEY.get(l.licenseType)?.name ?? l.licenseType}
                </TableCell>
                <TableCell>{l.licenseNumber}</TableCell>
                {!hideOwner ? (
                  <TableCell>{l.scope === 'network' ? 'Network-wide' : l.ownerName}</TableCell>
                ) : null}
                <TableCell>{OPS_SCOPE_BY_KEY.get(l.scope)?.name ?? l.scope}</TableCell>
                <TableCell>
                  {l.status != null ? (
                    <Badge variant="secondary">
                      {LICENSE_STATUS_BY_KEY.get(l.status)?.name ?? l.status}
                    </Badge>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell>
                  {l.deactivatedAt != null ? (
                    <Badge variant="outline">Deactivated</Badge>
                  ) : (
                    <Badge>Active</Badge>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={l.deactivatedAt != null}
                      onClick={() => setDocsHost(l)}
                    >
                      Docs
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={l.deactivatedAt != null}
                      onClick={() => setCredsHost(l)}
                    >
                      Credentials
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={l.deactivatedAt != null}
                      onClick={() => {
                        setEditLicense(l)
                        setFormOpen(true)
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={l.deactivatedAt != null}
                      onClick={() => setDeactivateItem(l)}
                    >
                      Deactivate
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <OpsLicenseForm
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) setEditLicense(null)
        }}
        license={editLicense}
        initialOwnerPracticeSlug={context?.practiceSlug}
        initialLocationSlug={context?.locationSlug}
      />

      {deactivateItem != null ? (
        <DeactivateOpsLicenseDialog
          license={deactivateItem}
          open={deactivateItem != null}
          onOpenChange={(open) => {
            if (!open) setDeactivateItem(null)
          }}
        />
      ) : null}

      {docsHost != null ? (
        <DocumentsPanel
          hostType="ops_license"
          hostSlug={docsHost.slug}
          hostLabel={docsHost.licenseNumber}
          open={docsHost != null}
          onOpenChange={(open) => {
            if (!open) setDocsHost(null)
          }}
        />
      ) : null}

      {credsHost != null ? (
        <ExternalCredentialsPanel
          hostType="ops_license"
          hostSlug={credsHost.slug}
          hostLabel={credsHost.licenseNumber}
          open={credsHost != null}
          onOpenChange={(open) => {
            if (!open) setCredsHost(null)
          }}
        />
      ) : null}
    </div>
  )
}
