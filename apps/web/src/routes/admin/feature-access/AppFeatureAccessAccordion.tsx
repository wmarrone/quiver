import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@quiver/core-ui/components/ui/accordion'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent } from '@quiver/core-ui/components/ui/card'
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
  allNavSectionKeysForFeatureAccess,
  featuresInNavSection,
  navCategoriesForFeatureAccess,
  navSectionsForFeatureAccess,
  type FeatureKey,
  type NavSectionKey,
} from '@quiver/types'
import type { AccessTriState } from './buildDefaultsState'
import { shouldShowFeatureAccessSwitch } from './platformFeatureAccessUi'

export type FeatureAccessRoleColumn = string

export type FeatureAccessColumnGroup = {
  id: string
  label: string
  columns: { id: string; label: string }[]
}

type FeatureAccessTableColumn = { id: string; label: string }

type AppFeatureAccessAccordionBaseProps = {
  getFeatureAccess: (featureKey: FeatureKey, columnId: FeatureAccessRoleColumn) => AccessTriState
  onFeatureAccessChange: (
    featureKey: FeatureKey,
    columnId: FeatureAccessRoleColumn,
    next: AccessTriState,
  ) => void
  /** When set, shows a control to clear every toggle in the section (inherit / no explicit allow). */
  onClearNavSection?: (sectionKey: NavSectionKey) => void
  /** When set, shows a control to enable every toggle in the section. */
  onEnableNavSection?: (sectionKey: NavSectionKey) => void
  /** Per-org overrides: org type of the selected organization (for platform column switch rules). */
  effectiveOrgType?: number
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

function FeatureSetMatrix({
  feats,
  columns,
  columnGroups,
  columnLabel,
  getFeatureAccess,
  onFeatureAccessChange,
  effectiveOrgType,
}: {
  feats: readonly { key: FeatureKey; label: string }[]
  columns: FeatureAccessTableColumn[]
  columnGroups: FeatureAccessColumnGroup[] | null
  columnLabel: (columnId: string) => string
  getFeatureAccess: (featureKey: FeatureKey, columnId: FeatureAccessRoleColumn) => AccessTriState
  onFeatureAccessChange: (
    featureKey: FeatureKey,
    columnId: FeatureAccessRoleColumn,
    next: AccessTriState,
  ) => void
  /** When set (per-org overrides), platform-role columns use this org type for switch visibility. */
  effectiveOrgType?: number
}) {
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
                    className="min-w-[88px] border-l text-center text-xs"
                  >
                    {group.label}
                  </TableHead>
                ))}
              </TableRow>
              <TableRow>
                {columnGroups.flatMap((group) =>
                  group.columns.map((col) => (
                    <TableHead key={col.id} className="min-w-[72px] border-l text-center text-xs">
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
            </TableRow>
          )}
        </TableHeader>
        <TableBody>
          {feats.map((f) => (
            <TableRow key={f.key}>
              <TableCell className="bg-background sticky left-0 z-10 text-sm">{f.label}</TableCell>
              {columns.map((col) => {
                const showSwitch = shouldShowFeatureAccessSwitch(f.key, col.id, {
                  effectiveOrgType,
                })
                return (
                  <TableCell key={col.id} className="p-1">
                    {showSwitch ? (
                      <div className="flex justify-center">
                        <Switch
                          size="sm"
                          checked={getFeatureAccess(f.key, col.id) === 'enabled'}
                          onCheckedChange={(on) =>
                            onFeatureAccessChange(f.key, col.id, on ? 'enabled' : 'inherit')
                          }
                          aria-label={`${f.label} for ${columnLabel(col.id)}`}
                        />
                      </div>
                    ) : null}
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function FeatureAccessSectionCard({
  sectionKey,
  sectionLabel,
  feats,
  showSectionActions,
  onEnableNavSection,
  onClearNavSection,
  matrixProps,
}: {
  sectionKey: NavSectionKey
  sectionLabel: string
  feats: ReturnType<typeof featuresInNavSection>
  showSectionActions: boolean
  onEnableNavSection?: (sectionKey: NavSectionKey) => void
  onClearNavSection?: (sectionKey: NavSectionKey) => void
  matrixProps: Pick<
    AppFeatureAccessAccordionProps,
    'getFeatureAccess' | 'onFeatureAccessChange' | 'effectiveOrgType'
  > & {
    columns: FeatureAccessTableColumn[]
    columnGroups: FeatureAccessColumnGroup[] | null
    columnLabel: (columnId: string) => string
  }
}) {
  return (
    <AccordionItem
      key={sectionKey}
      value={sectionKey}
      className="border-none [&>:first-child]:w-full"
    >
      <Card size="sm">
        <AccordionTrigger className="w-full items-center gap-2 px-4 py-3 hover:no-underline">
          <span className="flex-1 text-left text-sm font-medium">{sectionLabel}</span>
          {showSectionActions ? (
            <div className="flex shrink-0 items-center gap-2">
              {onEnableNavSection != null ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation()
                    onEnableNavSection(sectionKey)
                  }}
                >
                  Turn on section
                </Button>
              ) : null}
              {onClearNavSection != null ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation()
                    onClearNavSection(sectionKey)
                  }}
                >
                  Turn off section
                </Button>
              ) : null}
            </div>
          ) : null}
        </AccordionTrigger>
        <AccordionContent className="pb-0">
          <CardContent className="pb-4 pt-0">
            <FeatureSetMatrix
              feats={[...feats]}
              columns={matrixProps.columns}
              columnGroups={matrixProps.columnGroups}
              columnLabel={matrixProps.columnLabel}
              getFeatureAccess={matrixProps.getFeatureAccess}
              onFeatureAccessChange={matrixProps.onFeatureAccessChange}
              effectiveOrgType={matrixProps.effectiveOrgType}
            />
          </CardContent>
        </AccordionContent>
      </Card>
    </AccordionItem>
  )
}

export function AppFeatureAccessAccordion(props: AppFeatureAccessAccordionProps) {
  const { getFeatureAccess, onFeatureAccessChange, onClearNavSection, onEnableNavSection } = props
  const { columns, columnGroups, columnLabel } = resolveColumns(props)
  const showSectionActions = onClearNavSection != null || onEnableNavSection != null
  const categories = navCategoriesForFeatureAccess()
  const defaultOpen = allNavSectionKeysForFeatureAccess()

  const matrixProps = {
    columns,
    columnGroups,
    columnLabel,
    getFeatureAccess,
    onFeatureAccessChange,
    effectiveOrgType: props.effectiveOrgType,
  }

  return (
    <div className="space-y-8">
      {categories.map((category) => {
        const sections = navSectionsForFeatureAccess(category.key)
        if (sections.length === 0) {
          return null
        }
        return (
          <div key={category.key} className="space-y-3">
            <h2 className="text-muted-foreground px-1 text-xs font-semibold uppercase tracking-wide">
              {category.label}
            </h2>
            <Accordion type="multiple" className="space-y-3" defaultValue={defaultOpen}>
              {sections.map((section) => {
                const feats = featuresInNavSection(section.key)
                return (
                  <FeatureAccessSectionCard
                    key={section.key}
                    sectionKey={section.key}
                    sectionLabel={section.label}
                    feats={feats}
                    showSectionActions={showSectionActions}
                    onEnableNavSection={onEnableNavSection}
                    onClearNavSection={onClearNavSection}
                    matrixProps={matrixProps}
                  />
                )
              })}
            </Accordion>
          </div>
        )
      })}
    </div>
  )
}
