import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { DeactivateOpsLicenseDialog } from '@/components/operational/DeactivateOpsLicenseDialog'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import {
  licenseMatchesOpsContext,
  mergeOpsListContext,
  type OpsListContext,
} from '@/components/operational/opsListContext'
import { OPS_LENS_ALL, OpsOuTagFilters } from '@/components/operational/OpsOuTagFilters'
import { OpsLicenseForm } from '@/components/operational/OpsLicenseForm'
import { useLocationsList } from '@/hooks/useLocations'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import type { OpsLicenseResponse } from '@quiver/types'
import { LICENSE_STATUS_BY_KEY, LICENSE_TYPE_BY_KEY, OPS_SCOPE_BY_KEY } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
import type { Row } from '@tanstack/react-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { BadgeCheck } from 'lucide-react'
import { useMemo, useState } from 'react'

type OpsLicenseListProps = {
  context?: OpsListContext
}

function ownerLabel(l: OpsLicenseResponse): string {
  return l.scope === 'network' ? 'Network-wide' : l.ownerName
}

/** Blank values stay last when the column is sorted in either direction. */
function sortBlanksLast<T>(rowA: Row<T>, rowB: Row<T>, columnId: string): number {
  const a = rowA.getValue<string | null>(columnId)
  const b = rowB.getValue<string | null>(columnId)
  const aBlank = a == null || a.trim() === ''
  const bBlank = b == null || b.trim() === ''
  const desc =
    rowA
      .getAllCells()
      .find((cell) => cell.column.id === columnId)
      ?.column.getIsSorted() === 'desc'
  if (aBlank && bBlank) return 0
  if (aBlank) return desc ? -1 : 1
  if (bBlank) return desc ? 1 : -1
  if (a != null && b != null) {
    if (a < b) return -1
    if (a > b) return 1
  }
  return 0
}

export function OpsLicenseList({ context }: OpsLicenseListProps = {}) {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [operatingUnitFilter, setOperatingUnitFilter] = useState<string>(OPS_LENS_ALL)
  const [tagFilter, setTagFilter] = useState<string>(OPS_LENS_ALL)
  const [formOpen, setFormOpen] = useState(false)
  const [editLicense, setEditLicense] = useState<OpsLicenseResponse | null>(null)
  const [deactivateItem, setDeactivateItem] = useState<OpsLicenseResponse | null>(null)
  const [docsHost, setDocsHost] = useState<OpsLicenseResponse | null>(null)
  const [credsHost, setCredsHost] = useState<OpsLicenseResponse | null>(null)
  const hideOwner =
    context?.practiceSlug != null ||
    context?.locationSlug != null ||
    context?.operatingUnitSlug != null
  const hideOperatingUnit =
    context?.operatingUnitSlug != null && context.operatingUnitSlug.length > 0
  const hideTag = context?.tagSlug != null && context.tagSlug.length > 0

  const effectiveContext = useMemo(
    () =>
      mergeOpsListContext(context, {
        operatingUnitSlug:
          !hideOperatingUnit && operatingUnitFilter !== OPS_LENS_ALL
            ? operatingUnitFilter
            : undefined,
        tagSlug: !hideTag && tagFilter !== OPS_LENS_ALL ? tagFilter : undefined,
      }),
    [context, hideOperatingUnit, hideTag, operatingUnitFilter, tagFilter],
  )

  const listQuery = useOpsLicensesList({ includeDeactivated: showDeactivated })
  const locationsQuery = useLocationsList({ includeDeactivated: true })
  const rows = useMemo(() => {
    const locations = locationsQuery.data ?? []
    return (listQuery.data ?? []).filter((l) =>
      licenseMatchesOpsContext(l, effectiveContext, locations),
    )
  }, [listQuery.data, locationsQuery.data, effectiveContext])

  const columns = useMemo((): ColumnDef<OpsLicenseResponse>[] => {
    const cols: ColumnDef<OpsLicenseResponse>[] = [
      {
        id: 'type',
        accessorFn: (l) => LICENSE_TYPE_BY_KEY.get(l.licenseType)?.name ?? l.licenseType,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
        cell: ({ row }) => (
          <span className="font-medium">
            {LICENSE_TYPE_BY_KEY.get(row.original.licenseType)?.name ?? row.original.licenseType}
          </span>
        ),
        meta: { label: 'Type' },
      },
      {
        id: 'authority',
        accessorFn: (l) => l.issuingAuthority,
        sortingFn: sortBlanksLast,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Issuing authority" />,
        cell: ({ row }) => {
          const authority = row.original.issuingAuthority?.trim() ?? ''
          return authority.length > 0 ? authority : '—'
        },
        meta: { label: 'Issuing authority' },
      },
      {
        id: 'number',
        accessorKey: 'licenseNumber',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Number" />,
        cell: ({ row }) => row.original.licenseNumber,
        meta: { label: 'Number' },
      },
      {
        id: 'expiration',
        accessorFn: (l) => l.expirationDate,
        sortingFn: sortBlanksLast,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Expiration" />,
        cell: ({ row }) => row.original.expirationDate ?? '—',
        meta: { label: 'Expiration' },
      },
    ]

    if (!hideOwner) {
      cols.push({
        id: 'owner',
        accessorFn: (l) => ownerLabel(l),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Owner" />,
        cell: ({ row }) => ownerLabel(row.original),
        meta: { label: 'Owner' },
      })
    }

    cols.push(
      {
        id: 'scope',
        accessorFn: (l) => OPS_SCOPE_BY_KEY.get(l.scope)?.name ?? l.scope,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Scope" />,
        cell: ({ row }) => OPS_SCOPE_BY_KEY.get(row.original.scope)?.name ?? row.original.scope,
        meta: { label: 'Scope' },
      },
      {
        id: 'status',
        accessorFn: (l) =>
          l.status != null ? (LICENSE_STATUS_BY_KEY.get(l.status)?.name ?? l.status) : '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => {
          const l = row.original
          return l.status != null ? (
            <Badge variant="secondary">
              {LICENSE_STATUS_BY_KEY.get(l.status)?.name ?? l.status}
            </Badge>
          ) : (
            '—'
          )
        },
        meta: { label: 'Status' },
      },
      {
        id: 'active',
        accessorFn: (l) => (l.deactivatedAt != null ? 'Deactivated' : 'Active'),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Active" />,
        cell: ({ row }) =>
          row.original.deactivatedAt != null ? (
            <Badge variant="outline">Deactivated</Badge>
          ) : (
            <Badge>Active</Badge>
          ),
        meta: { label: 'Active' },
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const l = row.original
          return (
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
          )
        },
        meta: { label: 'Actions' },
      },
    )

    return cols
  }, [hideOwner])

  if (listQuery.isError) {
    return (
      <QueryError message="Failed to load licenses." onRetry={() => void listQuery.refetch()} />
    )
  }

  const toolbar = (
    <>
      <OpsOuTagFilters
        operatingUnitFilter={operatingUnitFilter}
        onOperatingUnitChange={setOperatingUnitFilter}
        tagFilter={tagFilter}
        onTagChange={setTagFilter}
        hideOperatingUnit={hideOperatingUnit}
        hideTag={hideTag}
        practiceSlug={context?.practiceSlug}
      />
      <div className="flex items-center gap-2">
        <Switch
          id="show-deactivated-licenses"
          checked={showDeactivated}
          onCheckedChange={setShowDeactivated}
        />
        <Label htmlFor="show-deactivated-licenses" className="cursor-pointer text-sm font-normal">
          Load deactivated
        </Label>
      </div>
    </>
  )

  const toolbarEnd = (
    <Button
      type="button"
      onClick={() => {
        setEditLicense(null)
        setFormOpen(true)
      }}
    >
      Add license
    </Button>
  )

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.slug}
        accessibleName="Licenses"
        toolbar={toolbar}
        toolbarEnd={toolbarEnd}
        isLoading={listQuery.isLoading}
        searchPlaceholder="Search licenses…"
        initialSorting={[{ id: 'expiration', desc: false }]}
        emptyState={
          <EmptyState
            icon={BadgeCheck}
            title={showDeactivated ? 'No licenses match' : 'No licenses yet'}
            description={
              showDeactivated
                ? 'Try turning off “Load deactivated” or add a license.'
                : 'Add business operating permits, sales-tax registrations, occupancy certificates, and related licenses.'
            }
            noFilterMatches={showDeactivated}
          />
        }
      />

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
