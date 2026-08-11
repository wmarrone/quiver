import { EmptyState } from '@/components/common/EmptyState'
import { DeactivateEquipmentDialog } from '@/components/operational/DeactivateEquipmentDialog'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import { EquipmentForm } from '@/components/operational/EquipmentForm'
import { EquipmentSummaryCard } from '@/components/operational/EquipmentSummaryCard'
import {
  equipmentMatchesOpsContext,
  type OpsListContext,
} from '@/components/operational/opsListContext'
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
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@quiver/core-ui/components/ui/toggle-group'
import { LayoutGrid, List, Wrench } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

type ViewMode = 'cards' | 'list'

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
  const hideOwner = context?.practiceSlug != null || context?.locationSlug != null

  const [showDeactivated, setShowDeactivated] = useState(false)
  const [categoryFilter, setCategoryFilter] = useState<string>(ALL)
  const [viewMode, setViewMode] = useState<ViewMode>('cards')
  const [formOpen, setFormOpen] = useState(false)
  const [editEquipment, setEditEquipment] = useState<EquipmentResponse | null>(null)
  const [deactivateItem, setDeactivateItem] = useState<EquipmentResponse | null>(null)
  const [docsHost, setDocsHost] = useState<EquipmentResponse | null>(null)
  const [credsHost, setCredsHost] = useState<EquipmentResponse | null>(null)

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

  const locationNamesBySlug = useMemo(() => {
    const map = new Map<string, string>()
    for (const loc of locationsQuery.data ?? []) {
      map.set(loc.slug, loc.name)
    }
    return map
  }, [locationsQuery.data])

  const rows = useMemo(() => {
    return (listQuery.data ?? []).filter((e) =>
      context != null ? equipmentMatchesOpsContext(e, context) : true,
    )
  }, [listQuery.data, context])

  const columns = useMemo((): ColumnDef<EquipmentResponse>[] => {
    const cols: ColumnDef<EquipmentResponse>[] = [
      {
        id: 'item',
        accessorFn: (e) =>
          `${displayName(e)} ${e.serialNumber ?? ''}`.trim(),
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

    if (!hideOwner) {
      cols.push({
        id: 'owner',
        accessorKey: 'ownerName',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Owner" />,
        cell: ({ row }) => row.original.ownerName,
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
        header: () => <div className="text-right">Actions</div>,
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
      },
    )

    return cols
  }, [lockedCategory, hideOwner])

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

  if (sessionLoading || principal == null || listQuery.isLoading) {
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
        Failed to load equipment.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {!hideChrome ? (
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{pageTitle}</h1>
          <p className="text-muted-foreground text-sm">Organization: {orgName}</p>
        </div>
      ) : null}

      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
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
          <div className="flex items-center gap-2 pb-2">
            <Switch
              id="show-deactivated-equipment"
              checked={showDeactivated}
              onCheckedChange={setShowDeactivated}
            />
            <Label
              htmlFor="show-deactivated-equipment"
              className="cursor-pointer text-sm font-normal"
            >
              Load deactivated
            </Label>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            value={viewMode}
            onValueChange={(v) => {
              if (v === 'cards' || v === 'list') setViewMode(v)
            }}
            variant="outline"
            size="sm"
            aria-label="View mode"
          >
            <ToggleGroupItem value="cards" aria-label="Cards view">
              <LayoutGrid className="size-4" />
              Cards
            </ToggleGroupItem>
            <ToggleGroupItem value="list" aria-label="List view">
              <List className="size-4" />
              List
            </ToggleGroupItem>
          </ToggleGroup>
          {!hideChrome ? (
            <Button type="button" variant="outline" asChild>
              <Link
                to={
                  lockedCategory
                    ? `/operational/equipment/import?category=${category}`
                    : '/operational/equipment/import'
                }
              >
                Import
              </Link>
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
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState title="No equipment yet" description={emptyDescription} icon={Wrench} />
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((e) => (
            <EquipmentSummaryCard
              key={e.id}
              equipment={e}
              locationNamesBySlug={locationNamesBySlug}
              hideOwner={hideOwner}
              onEdit={(item) => {
                setEditEquipment(item)
                setFormOpen(true)
              }}
            />
          ))}
        </div>
      ) : (
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(r) => String(r.id)}
          accessibleName={pageTitle}
          searchPlaceholder="Search equipment…"
          initialSorting={[{ id: 'item', desc: false }]}
          emptyState={
            <EmptyState title="No equipment match" description={emptyDescription} icon={Wrench} />
          }
        />
      )}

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
