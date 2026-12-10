import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { CalibrationDueCell } from '@/components/operational/CalibrationDueCell'
import { DeactivateEquipmentDialog } from '@/components/operational/DeactivateEquipmentDialog'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import { EquipmentForm } from '@/components/operational/EquipmentForm'
import {
  equipmentMatchesOpsContext,
  mergeOpsListContext,
  type OpsListContext,
} from '@/components/operational/opsListContext'
import { OPS_LENS_ALL, OpsOuTagFilters } from '@/components/operational/OpsOuTagFilters'
import { OpsOwnerFilter } from '@/components/operational/OpsOwnerFilter'
import { matchesOpsOwnerFilter, opsOwnerLabel } from '@/components/operational/opsOwnerFilter'
import { useOpsOwnerFilter } from '@/components/operational/useOpsOwnerFilter'
import { sortBlanksLast } from '@/components/operational/sortBlanksLast'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useLocationsList } from '@/hooks/useLocations'
import { useSessionQuery } from '@/hooks/useSession'
import type { EquipmentCategoryKey, EquipmentResponse } from '@quiver/types'
import {
  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY,
  BUSINESS_EQUIPMENT_TYPE_BY_KEY,
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_CATEGORY_BY_KEY,
} from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { TooltipProvider } from '@quiver/core-ui/components/ui/tooltip'
import { Wrench } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

const ALL = 'all'

function typeLabel(e: EquipmentResponse): string {
  if (e.category === 'audiology') {
    return AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.get(e.equipmentType)?.name ?? e.equipmentType
  }
  return BUSINESS_EQUIPMENT_TYPE_BY_KEY.get(e.equipmentType)?.name ?? e.equipmentType
}

function displayName(e: EquipmentResponse): string {
  const parts = [e.make, e.model].filter((p): p is string => p != null && p.length > 0)
  if (parts.length > 0) return parts.join(' ')
  return typeLabel(e)
}

type EquipmentManagementViewProps = {
  /** When set, locks the list/form to that category (hides category filter + column). */
  category?: EquipmentCategoryKey
  /** When set, filters to a practice/location and hides the page chrome. */
  context?: OpsListContext
  /** When true (default when context is set), omit the page title block. */
  embedded?: boolean
}

export function EquipmentManagementView({
  category,
  context,
  embedded,
}: EquipmentManagementViewProps) {
  const { data: session, isLoading: sessionLoading } = useSessionQuery()
  const principal = session?.principal
  const orgName = useActiveOrgName()
  const lockedCategory = category != null
  const hideChrome = embedded === true || context != null
  const showCalibrationDue = category === 'audiology' && !hideChrome
  const hideOperatingUnit =
    context?.operatingUnitSlug != null && context.operatingUnitSlug.length > 0
  const hideTag = context?.tagSlug != null && context.tagSlug.length > 0

  const [showDeactivated, setShowDeactivated] = useState(false)
  const [categoryFilter, setCategoryFilter] = useState<string>(ALL)
  const [operatingUnitFilter, setOperatingUnitFilter] = useState<string>(OPS_LENS_ALL)
  const [tagFilter, setTagFilter] = useState<string>(OPS_LENS_ALL)
  const [formOpen, setFormOpen] = useState(false)
  const [editEquipment, setEditEquipment] = useState<EquipmentResponse | null>(null)
  const [deactivateItem, setDeactivateItem] = useState<EquipmentResponse | null>(null)
  const [docsHost, setDocsHost] = useState<EquipmentResponse | null>(null)
  const [credsHost, setCredsHost] = useState<EquipmentResponse | null>(null)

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

  const effectiveCategory = lockedCategory
    ? category
    : categoryFilter !== ALL
      ? categoryFilter
      : undefined

  const listQuery = useEquipmentList({
    includeDeactivated: showDeactivated,
    ...(effectiveCategory != null ? { category: effectiveCategory } : {}),
  })
  const locationsQuery = useLocationsList({ includeDeactivated: true })
  const owner = useOpsOwnerFilter(listQuery.data, context)

  const rows = useMemo(() => {
    const locations = locationsQuery.data ?? []
    return (listQuery.data ?? []).filter(
      (e) =>
        equipmentMatchesOpsContext(e, effectiveContext, locations) &&
        matchesOpsOwnerFilter(e, owner.value),
    )
  }, [listQuery.data, locationsQuery.data, effectiveContext, owner.value])

  const columns = useMemo((): ColumnDef<EquipmentResponse>[] => {
    const cols: ColumnDef<EquipmentResponse>[] = [
      {
        id: 'item',
        accessorFn: (e) => `${displayName(e)} ${e.serialNumber ?? ''}`.trim(),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Item" />,
        cell: ({ row }) => {
          const e = row.original
          return (
            <div>
              <div className="font-medium">{displayName(e)}</div>
              {e.serialNumber != null && e.serialNumber.length > 0 ? (
                <div className="text-muted-foreground font-mono text-xs">{e.serialNumber}</div>
              ) : null}
            </div>
          )
        },
        meta: { label: 'Item', enableColumnFilter: true },
      },
    ]

    if (!lockedCategory) {
      cols.push({
        id: 'category',
        accessorFn: (e) => EQUIPMENT_CATEGORY_BY_KEY.get(e.category)?.name ?? e.category,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Category" />,
        cell: ({ row }) => (
          <Badge variant="secondary">
            {EQUIPMENT_CATEGORY_BY_KEY.get(row.original.category)?.name ?? row.original.category}
          </Badge>
        ),
        meta: { label: 'Category' },
      })
    }

    cols.push({
      id: 'type',
      accessorFn: (e) => typeLabel(e),
      header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
      cell: ({ getValue }) => (
        <span className="text-muted-foreground text-sm">{String(getValue())}</span>
      ),
      meta: { label: 'Type' },
    })

    if (showCalibrationDue) {
      cols.push({
        id: 'calibrationDue',
        accessorFn: (e) => e.calibrationDueDate,
        sortingFn: sortBlanksLast,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Calibration due" />,
        cell: ({ row }) => (
          <CalibrationDueCell
            calibrationDueDate={row.original.calibrationDueDate}
            deactivatedAt={row.original.deactivatedAt}
          />
        ),
        meta: { label: 'Calibration due' },
      })
    }

    if (!owner.hideOwner) {
      cols.push({
        id: 'owner',
        accessorFn: opsOwnerLabel,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Owner" />,
        cell: ({ row }) => opsOwnerLabel(row.original),
        meta: { label: 'Owner' },
      })
    }

    cols.push(
      {
        id: 'locations',
        accessorFn: (e) => e.locationSlugs.length,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Locations" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm">
            {row.original.locationSlugs.length === 0 ? '—' : `${row.original.locationSlugs.length}`}
          </span>
        ),
        meta: { label: 'Locations' },
      },
      {
        id: 'status',
        accessorFn: (e) => (e.deactivatedAt != null ? 'Deactivated' : 'Active'),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) =>
          row.original.deactivatedAt != null ? (
            <Badge variant="outline">Deactivated</Badge>
          ) : (
            <Badge variant="default">Active</Badge>
          ),
        meta: { label: 'Status' },
      },
      {
        id: 'actions',
        enableSorting: false,
        enableHiding: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const e = row.original
          return (
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={e.deactivatedAt != null}
                onClick={() => setDocsHost(e)}
              >
                Docs
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={e.deactivatedAt != null}
                onClick={() => setCredsHost(e)}
              >
                Credentials
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={e.deactivatedAt != null}
                onClick={() => {
                  setEditEquipment(e)
                  setFormOpen(true)
                }}
              >
                Edit
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={e.deactivatedAt != null}
                onClick={() => setDeactivateItem(e)}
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
  }, [lockedCategory, showCalibrationDue, owner.hideOwner])

  const pageTitle = lockedCategory
    ? category === 'audiology'
      ? 'Audiology equipment'
      : 'Business equipment'
    : 'Equipment management'

  const emptyDescription = lockedCategory
    ? category === 'audiology'
      ? 'Add audiology equipment for this practice.'
      : 'Add business equipment for this practice.'
    : 'Add audiology or business equipment for this practice.'

  if (sessionLoading || principal == null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (listQuery.isError) {
    return (
      <QueryError message="Failed to load equipment." onRetry={() => void listQuery.refetch()} />
    )
  }

  const listIsFiltered = showDeactivated || categoryFilter !== ALL || owner.isActive

  const toolbar = (
    <>
      <OpsOwnerFilter id="equipment-owner-filter" filter={owner} />
      {!lockedCategory ? (
        <div className="space-y-2">
          <Label>Category</Label>
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="w-full sm:w-44">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All categories</SelectItem>
              {EQUIPMENT_CATEGORIES.map((c) => (
                <SelectItem key={c.key} value={c.key}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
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
          id="show-deactivated-equipment"
          checked={showDeactivated}
          onCheckedChange={setShowDeactivated}
        />
        <Label htmlFor="show-deactivated-equipment" className="cursor-pointer text-sm font-normal">
          Load deactivated
        </Label>
      </div>
    </>
  )

  const toolbarEnd = (
    <>
      {!hideChrome && category != null ? (
        <Button type="button" variant="outline" asChild>
          <Link to={`/operational/equipment/${category}/import`}>Import</Link>
        </Button>
      ) : null}
      <Button
        type="button"
        onClick={() => {
          setEditEquipment(null)
          setFormOpen(true)
        }}
      >
        Add equipment
      </Button>
    </>
  )

  return (
    <div className="flex flex-col gap-4">
      {!hideChrome ? (
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{pageTitle}</h1>
          <p className="text-muted-foreground text-sm">Organization: {orgName}</p>
        </div>
      ) : null}

      <TooltipProvider>
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(r) => String(r.id)}
          accessibleName={pageTitle}
          toolbar={toolbar}
          toolbarEnd={toolbarEnd}
          isLoading={listQuery.isLoading}
          searchPlaceholder="Search equipment…"
          initialSorting={[{ id: 'item', desc: false }]}
          emptyState={
            <EmptyState
              title={listIsFiltered ? 'No equipment match' : 'No equipment yet'}
              description={
                owner.isActive
                  ? 'No equipment for that owner. Choose All owners to see them.'
                  : showDeactivated || categoryFilter !== ALL
                    ? 'Try changing filters or add equipment.'
                    : emptyDescription
              }
              icon={Wrench}
              noFilterMatches={listIsFiltered}
            />
          }
        />
      </TooltipProvider>

      <EquipmentForm
        open={formOpen}
        onOpenChange={(o) => {
          setFormOpen(o)
          if (!o) setEditEquipment(null)
        }}
        equipment={editEquipment}
        lockedCategory={lockedCategory ? category : undefined}
        initialOwnerPracticeSlug={context?.practiceSlug}
        initialLocationSlugs={
          context?.locationSlug != null && context.locationSlug.length > 0
            ? [context.locationSlug]
            : undefined
        }
      />
      {deactivateItem != null ? (
        <DeactivateEquipmentDialog
          equipment={deactivateItem}
          open
          onOpenChange={(o) => {
            if (!o) setDeactivateItem(null)
          }}
        />
      ) : null}
      {docsHost != null ? (
        <DocumentsPanel
          hostType="equipment"
          hostSlug={docsHost.slug}
          hostLabel={displayName(docsHost)}
          open={docsHost != null}
          onOpenChange={(open) => {
            if (!open) setDocsHost(null)
          }}
        />
      ) : null}
      {credsHost != null ? (
        <ExternalCredentialsPanel
          hostType="equipment"
          hostSlug={credsHost.slug}
          hostLabel={displayName(credsHost)}
          open={credsHost != null}
          onOpenChange={(open) => {
            if (!open) setCredsHost(null)
          }}
        />
      ) : null}
    </div>
  )
}
