import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@quiver/core-ui/components/ui/accordion'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent } from '@quiver/core-ui/components/ui/card'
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
import { FEATURE_SETS, FEATURES_BY_SET, type FeatureKey, type FeatureSetKey } from '@quiver/types'
import type { AccessTriState } from './buildDefaultsState'

export type FeatureAccessRoleColumn = string

export type AppFeatureAccessAccordionProps = {
  roles: readonly FeatureAccessRoleColumn[]
  roleLabel: (role: FeatureAccessRoleColumn) => string
  getFeatureAccess: (featureKey: FeatureKey, role: FeatureAccessRoleColumn) => AccessTriState
  onFeatureAccessChange: (
    featureKey: FeatureKey,
    role: FeatureAccessRoleColumn,
    next: AccessTriState,
  ) => void
  /** When set, shows a control to clear every toggle in the set (inherit / no explicit allow). */
  onClearFeatureSet?: (setKey: FeatureSetKey) => void
}

export function AppFeatureAccessAccordion({
  roles,
  roleLabel,
  getFeatureAccess,
  onFeatureAccessChange,
  onClearFeatureSet,
}: AppFeatureAccessAccordionProps) {
  return (
    <Accordion
      type="multiple"
      className="w-full rounded-lg border"
      defaultValue={[...FEATURE_SETS.map((s) => s.key)]}
    >
      {FEATURE_SETS.map((set) => {
        const feats = FEATURES_BY_SET.get(set.key) ?? []
        return (
          <AccordionItem key={set.key} value={set.key} className="px-1">
            <AccordionTrigger className="py-3 hover:no-underline">{set.label}</AccordionTrigger>
            <AccordionContent className="pb-3">
              <Card size="sm" className="shadow-none">
                <CardContent className="space-y-4 pt-1">
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <Label className="text-muted-foreground text-xs font-medium tracking-wide">
                      Features
                    </Label>
                    {onClearFeatureSet != null ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() => onClearFeatureSet(set.key)}
                      >
                        Turn off set
                      </Button>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="bg-background sticky left-0 z-10 min-w-[160px] text-xs">
                              Feature
                            </TableHead>
                            {roles.map((role) => (
                              <TableHead key={role} className="min-w-[88px] text-center text-xs">
                                {roleLabel(role)}
                              </TableHead>
                            ))}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {feats.map((f) => (
                            <TableRow key={f.key}>
                              <TableCell className="bg-background sticky left-0 z-10 text-sm">
                                {f.label}
                              </TableCell>
                              {roles.map((role) => {
                                const v = getFeatureAccess(f.key, role)
                                const checked = v === 'enabled'
                                return (
                                  <TableCell key={role} className="p-1">
                                    <div className="flex justify-center">
                                      <Switch
                                        size="sm"
                                        checked={checked}
                                        onCheckedChange={(on) =>
                                          onFeatureAccessChange(
                                            f.key,
                                            role,
                                            on ? 'enabled' : 'inherit',
                                          )
                                        }
                                        aria-label={`${f.label} for ${roleLabel(role)}`}
                                      />
                                    </div>
                                  </TableCell>
                                )
                              })}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </AccordionContent>
          </AccordionItem>
        )
      })}
    </Accordion>
  )
}
