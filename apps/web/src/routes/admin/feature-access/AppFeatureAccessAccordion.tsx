import { cn } from '@quiver/core-ui/lib/utils'
import { Button } from '@quiver/core-ui/components/ui/button'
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
  featuresInNavSection,
  personAssignmentFor,
  navCategoriesForProductFamily,
  navSectionsForFeatureAccess,
  productFamiliesOrdered,
  type FeatureKey,
  type NavSectionKey,
} from '@quiver/types'
import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import type { AccessTriState } from './buildDefaultsState'

export type FeatureAccessRoleColumn = string

export type FeatureAccessColumnGroup = {
  id: string
  label: string
  columns: { id: string; label: string }[]
}

type FeatureAccessTableColumn = { id: string; label: string }

type FeatureAccessSectionRow = {
  sectionKey: NavSectionKey
  sectionLabel: string
  feats: ReturnType<typeof featuresInNavSection>
}

type AppFeatureAccessAccordionBaseProps = {
  getFeatureAccess: (featureKey: FeatureKey, columnId: FeatureAccessRoleColumn) => AccessTriState
  onFeatureAccessChange: (
    featureKey: FeatureKey,
    columnId: FeatureAccessRoleColumn,
    next: AccessTriState,
  ) => void
  /** When set, shows a control to clear every toggle in the section. */
  onClearNavSection?: (sectionKey: NavSectionKey) => void
  /** When set, shows a control to enable every toggle in the section. */
  onEnableNavSection?: (sectionKey: NavSectionKey) => void
  /** Optional org slug for linking holder counts to `/admin/orgs/:slug/users?featureKey=...`. */
  holdersOrgSlug?: string
  /** Optional featureKey -> holder count map for the selected org. */
  holderCounts?: Readonly<Record<string, number>>
  /** Load state for holderCounts; shows `…` while loading and `—` on error instead of `0`. */
  holdersStatus?: 'loading' | 'error' | 'ready'
  /** True when the selected org is a regular Network. Used when orgType is omitted. */
  isRegularNetwork?: boolean
  /** Home org type. With isPracticeGroup, the per-person caption comes from personAssignmentFor. */
  orgType?: number
  isPracticeGroup?: boolean
}

type FlatColumnsProps = AppFeatureAccessAccordionBaseProps & {
  columnGroups?: undefined
  roles: readonly FeatureAccessRoleColumn[]
  roleLabel: (role: FeatureAccessRoleColumn) => string
}

type GroupedColumnsProps = AppFeatureAccessAccordionBaseProps & {
  columnGroups: readonly FeatureAccessColumnGroup[]
  roles?: undefined
  roleLabel?: undefined
}

export type AppFeatureAccessAccordionProps = FlatColumnsProps | GroupedColumnsProps

function resolveColumns(props: AppFeatureAccessAccordionProps): {
  columns: FeatureAccessTableColumn[]
  columnGroups: FeatureAccessColumnGroup[] | null
  columnLabel: (columnId: string) => string
} {
  if (props.columnGroups != null) {
    const columns = props.columnGroups.flatMap((g) => g.columns)
    const labelById = new Map(columns.map((c) => [c.id, c.label]))
    return {
      columns,
      columnGroups: [...props.columnGroups],
      columnLabel: (id) => labelById.get(id) ?? id,
    }
  }
  return {
    columns: props.roles.map((role) => ({ id: role, label: props.roleLabel(role) })),
    columnGroups: null,
    columnLabel: props.roleLabel,
  }
}

/** Left/right borders on the first and last role column of each org-type group. */
function toggleCellBorderByColumnId(
  columnGroups: readonly FeatureAccessColumnGroup[] | null,
): Map<string, string> {
  const borders = new Map<string, string>()
  if (columnGroups == null) {
    return borders
  }
  for (const group of columnGroups) {
    group.columns.forEach((col, index) => {
      const classes = cn(
        index === 0 && 'border-l',
        index === group.columns.length - 1 && 'border-r',
      )
      if (classes) {
        borders.set(col.id, classes)
      }
    })
  }
  return borders
}

function FeatureAccessCategoryTable({
  sections,
  columns,
  columnGroups,
  columnLabel,
  getFeatureAccess,
  onFeatureAccessChange,
  showSectionActions,
  onEnableNavSection,
  onClearNavSection,
  holdersOrgSlug,
  holderCounts,
  holdersStatus = 'ready',
  isRegularNetwork = false,
  orgType,
  isPracticeGroup = false,
}: {
  sections: readonly FeatureAccessSectionRow[]
  columns: FeatureAccessTableColumn[]
  columnGroups: FeatureAccessColumnGroup[] | null
  columnLabel: (columnId: string) => string
  getFeatureAccess: (featureKey: FeatureKey, columnId: FeatureAccessRoleColumn) => AccessTriState
  onFeatureAccessChange: (
    featureKey: FeatureKey,
    columnId: FeatureAccessRoleColumn,
    next: AccessTriState,
  ) => void
  showSectionActions: boolean
  onEnableNavSection?: (sectionKey: NavSectionKey) => void
  onClearNavSection?: (sectionKey: NavSectionKey) => void
  holdersOrgSlug?: string
  holderCounts?: Readonly<Record<string, number>>
  holdersStatus?: 'loading' | 'error' | 'ready'
  isRegularNetwork?: boolean
  orgType?: number
  isPracticeGroup?: boolean
}) {
  const showHolders = holdersOrgSlug != null && holdersOrgSlug.length > 0
  const sectionHeaderColSpan = 1 + columns.length + (showHolders ? 1 : 0)
  const toggleCellBorders = toggleCellBorderByColumnId(columnGroups)

  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          {columnGroups != null ? (
            <>
              <TableRow>
                <TableHead
                  rowSpan={2}
                  className="bg-background sticky left-0 z-10 min-w-[160px] align-bottom text-xs"
                >
                  Feature
                </TableHead>
                {columnGroups.map((group) => (
                  <TableHead
                    key={group.id}
                    colSpan={group.columns.length}
                    className="min-w-[88px] border-x text-center text-xs"
                  >
                    {group.label}
                  </TableHead>
                ))}
                {showHolders ? (
                  <TableHead rowSpan={2} className="min-w-[80px] text-right align-bottom text-xs">
                    Holders
                  </TableHead>
                ) : null}
              </TableRow>
              <TableRow>
                {columnGroups.flatMap((group) =>
                  group.columns.map((col, index) => (
                    <TableHead
                      key={col.id}
                      className={cn(
                        'min-w-[72px] text-center text-xs',
                        index === 0 && 'border-l',
                        index === group.columns.length - 1 && 'border-r',
                      )}
                    >
                      {col.label}
                    </TableHead>
                  )),
                )}
              </TableRow>
            </>
          ) : (
            <TableRow>
              <TableHead className="bg-background sticky left-0 z-10 min-w-[160px] text-xs">
                Feature
              </TableHead>
              {columns.map((col) => (
                <TableHead key={col.id} className="min-w-[88px] text-center text-xs">
                  {col.label}
                </TableHead>
              ))}
              {showHolders ? (
                <TableHead className="min-w-[80px] text-right text-xs">Holders</TableHead>
              ) : null}
            </TableRow>
          )}
        </TableHeader>
        <TableBody>
          {sections.map((section) => (
            <Fragment key={section.sectionKey}>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableCell colSpan={sectionHeaderColSpan} className="py-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{section.sectionLabel}</span>
                    {showSectionActions ? (
                      <div className="flex shrink-0 items-center gap-2">
                        {onEnableNavSection != null ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onEnableNavSection(section.sectionKey)}
                          >
                            Turn on section
                          </Button>
                        ) : null}
                        {onClearNavSection != null ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onClearNavSection(section.sectionKey)}
                          >
                            Turn off section
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
              {section.feats.map((f) => {
                const count = holderCounts?.[f.key] ?? 0
                return (
                  <TableRow key={f.key}>
                    <TableCell className="bg-background sticky left-0 z-10 text-sm">
                      <div>
                        <span>{f.label}</span>
                        {personAssignmentFor(
                          f.key,
                          orgType ?? (isRegularNetwork ? 1 : 5),
                          isPracticeGroup,
                        ).required ? (
                          <p className="text-muted-foreground text-xs">
                            Eligible roles (per-person assignment)
                          </p>
                        ) : null}
                      </div>
                    </TableCell>
                    {columns.map((col) => {
                      return (
                        <TableCell
                          key={col.id}
                          className={cn('p-1', toggleCellBorders.get(col.id))}
                        >
                          <div className="flex justify-center">
                            <Switch
                              size="sm"
                              checked={getFeatureAccess(f.key, col.id) === 'enabled'}
                              onCheckedChange={(on) =>
                                onFeatureAccessChange(f.key, col.id, on ? 'enabled' : 'disabled')
                              }
                              aria-label={`${f.label} for ${columnLabel(col.id)}`}
                            />
                          </div>
                        </TableCell>
                      )
                    })}
                    {showHolders ? (
                      <TableCell className="text-right text-xs">
                        {holdersStatus === 'loading' ? (
                          <span className="text-muted-foreground" aria-label="Loading holder count">
                            …
                          </span>
                        ) : holdersStatus === 'error' ? (
                          <span
                            className="text-muted-foreground"
                            title="Holder counts could not be loaded"
                            aria-label="Holder count unavailable"
                          >
                            —
                          </span>
                        ) : (
                          <Link
                            to={`/admin/orgs/${encodeURIComponent(holdersOrgSlug)}/users?featureKey=${encodeURIComponent(f.key)}`}
                            className="text-primary underline-offset-4 hover:underline"
                          >
                            {count}
                          </Link>
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                )
              })}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export function AppFeatureAccessAccordion(props: AppFeatureAccessAccordionProps) {
  const {
    getFeatureAccess,
    onFeatureAccessChange,
    onClearNavSection,
    onEnableNavSection,
    holdersOrgSlug,
    holderCounts,
    holdersStatus,
    isRegularNetwork,
    orgType,
    isPracticeGroup,
  } = props
  const { columns, columnGroups, columnLabel } = resolveColumns(props)
  const showSectionActions = onClearNavSection != null || onEnableNavSection != null
  const families = productFamiliesOrdered()

  return (
    <div className="space-y-8">
      {families.map((family) => {
        const categories = navCategoriesForProductFamily(family.key)
        const sections = categories.flatMap((category) =>
          navSectionsForFeatureAccess(category.key).map((section) => ({
            sectionKey: section.key,
            sectionLabel: `${category.label} · ${section.label}`,
            feats: featuresInNavSection(section.key),
          })),
        )
        if (sections.length === 0) {
          return null
        }
        return (
          <div key={family.key} className="space-y-3">
            <div className="space-y-1 px-1">
              <h2 className="text-sm font-semibold tracking-tight">{family.label}</h2>
              <p className="text-muted-foreground text-xs">
                Registry: {family.registryShortcodes.join(', ')}. Grouped from nav categories —
                access remains features-only.
              </p>
            </div>
            <FeatureAccessCategoryTable
              sections={sections}
              columns={columns}
              columnGroups={columnGroups}
              columnLabel={columnLabel}
              getFeatureAccess={getFeatureAccess}
              onFeatureAccessChange={onFeatureAccessChange}
              showSectionActions={showSectionActions}
              onEnableNavSection={onEnableNavSection}
              onClearNavSection={onClearNavSection}
              holdersOrgSlug={holdersOrgSlug}
              holderCounts={holderCounts}
              holdersStatus={holdersStatus}
              isRegularNetwork={isRegularNetwork}
              orgType={orgType}
              isPracticeGroup={isPracticeGroup}
            />
          </div>
        )
      })}
    </div>
  )
}
