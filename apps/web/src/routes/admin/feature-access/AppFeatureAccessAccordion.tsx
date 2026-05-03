import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@quiver/core-ui/components/ui/accordion'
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
import {
  APPS,
  FEATURES_BY_APP,
  PLATFORM_ADMIN_APP_KEY,
  PLATFORM_ADMIN_ROLE_KEY,
  isPlatformAdminFeatureKey,
  isPlatformOrgTypeCode,
  type AppKey,
  type FeatureKey,
} from '@quiver/types'
import type { AccessTriState } from './buildDefaultsState'

export type FeatureAccessRoleColumn = string

export type AppFeatureAccessAccordionProps = {
  /** Organization type code (defaults tab or selected org). Omit or use non-platform to hide Platform admin app. */
  homeOrgTypeCode: number | undefined
  roles: readonly FeatureAccessRoleColumn[]
  roleLabel: (role: FeatureAccessRoleColumn) => string
  getAppAccess: (appKey: AppKey, role: FeatureAccessRoleColumn) => AccessTriState
  onAppAccessChange: (appKey: AppKey, role: FeatureAccessRoleColumn, next: AccessTriState) => void
  getFeatureAccess: (featureKey: FeatureKey, role: FeatureAccessRoleColumn) => AccessTriState
  onFeatureAccessChange: (
    featureKey: FeatureKey,
    role: FeatureAccessRoleColumn,
    next: AccessTriState,
  ) => void
}

function isAppOnForRole(
  getAppAccess: AppFeatureAccessAccordionProps['getAppAccess'],
  homeOrgTypeCode: number | undefined,
  appKey: AppKey,
  role: FeatureAccessRoleColumn,
): boolean {
  if (
    appKey === PLATFORM_ADMIN_APP_KEY &&
    showPlatformAdminApp(homeOrgTypeCode) &&
    role === PLATFORM_ADMIN_ROLE_KEY
  ) {
    return true
  }
  return getAppAccess(appKey, role) === 'enabled'
}

function appEnabledForAnyRole(
  getAppAccess: AppFeatureAccessAccordionProps['getAppAccess'],
  homeOrgTypeCode: number | undefined,
  appKey: AppKey,
  roles: readonly FeatureAccessRoleColumn[],
): boolean {
  return roles.some((role) => isAppOnForRole(getAppAccess, homeOrgTypeCode, appKey, role))
}

function showPlatformAdminApp(homeOrgTypeCode: number | undefined): boolean {
  return homeOrgTypeCode !== undefined && isPlatformOrgTypeCode(homeOrgTypeCode)
}

export function AppFeatureAccessAccordion({
  homeOrgTypeCode,
  roles,
  roleLabel,
  getAppAccess,
  onAppAccessChange,
  getFeatureAccess,
  onFeatureAccessChange,
}: AppFeatureAccessAccordionProps) {
  const appsListed = APPS.filter(
    (app) => app.key !== PLATFORM_ADMIN_APP_KEY || showPlatformAdminApp(homeOrgTypeCode),
  )

  return (
    <Accordion type="multiple" className="w-full rounded-lg border" defaultValue={[]}>
      {appsListed.map((app) => {
        const feats = FEATURES_BY_APP.get(app.key) ?? []
        const showFeaturesBlock = feats.length > 0
        const anyAppRole = appEnabledForAnyRole(getAppAccess, homeOrgTypeCode, app.key, roles)
        const lockPlatformAdminFeatures =
          showPlatformAdminApp(homeOrgTypeCode) && app.key === PLATFORM_ADMIN_APP_KEY

        return (
          <AccordionItem key={app.key} value={app.key} className="px-1">
            <AccordionTrigger className="py-3 hover:no-underline">{app.label}</AccordionTrigger>
            <AccordionContent className="pb-3">
              <Card size="sm" className="shadow-none">
                <CardContent className="space-y-4 pt-1">
                  <div className="space-y-2">
                    <Label className="text-muted-foreground text-xs font-medium tracking-wide">
                      App access
                    </Label>
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="bg-background sticky left-0 z-10 min-w-[120px] text-xs">
                              App
                            </TableHead>
                            {roles.map((role) => (
                              <TableHead key={role} className="min-w-[100px] text-center text-xs">
                                {roleLabel(role)}
                              </TableHead>
                            ))}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          <TableRow>
                            <TableCell className="bg-background sticky left-0 z-10 text-sm font-medium">
                              {app.label}
                            </TableCell>
                            {roles.map((role) => {
                              const v = getAppAccess(app.key, role)
                              const checked = v === 'enabled'
                              const readOnlyPlatformAdminAppSwitch =
                                lockPlatformAdminFeatures && role === PLATFORM_ADMIN_ROLE_KEY
                              return (
                                <TableCell key={role} className="p-1">
                                  <div className="flex justify-center">
                                    <Switch
                                      size="sm"
                                      checked={readOnlyPlatformAdminAppSwitch ? true : checked}
                                      disabled={readOnlyPlatformAdminAppSwitch}
                                      onCheckedChange={(on) =>
                                        onAppAccessChange(app.key, role, on ? 'enabled' : 'inherit')
                                      }
                                      aria-label={
                                        readOnlyPlatformAdminAppSwitch
                                          ? `${app.label} for ${roleLabel(role)} — always on for platform operators`
                                          : `${app.label} for ${roleLabel(role)}`
                                      }
                                    />
                                  </div>
                                </TableCell>
                              )
                            })}
                          </TableRow>
                        </TableBody>
                      </Table>
                    </div>
                  </div>

                  {showFeaturesBlock ? (
                    anyAppRole ? (
                      <div className="space-y-2">
                        <Label className="text-muted-foreground text-xs font-medium tracking-wide">
                          Features
                        </Label>
                        <div className="overflow-x-auto rounded-md border">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead className="bg-background sticky left-0 z-10 min-w-[160px] text-xs">
                                  Feature
                                </TableHead>
                                {roles.map((role) => (
                                  <TableHead
                                    key={role}
                                    className="min-w-[88px] text-center text-xs"
                                  >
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
                                    const appOn = isAppOnForRole(
                                      getAppAccess,
                                      homeOrgTypeCode,
                                      app.key,
                                      role,
                                    )
                                    if (!appOn) {
                                      return (
                                        <TableCell
                                          key={role}
                                          className="bg-muted/40 p-1"
                                          aria-label={`${f.label} for ${roleLabel(role)} — unavailable while app is off for this role`}
                                        />
                                      )
                                    }
                                    const v = getFeatureAccess(f.key, role)
                                    const checked = v === 'enabled'
                                    const readOnlyFeature =
                                      lockPlatformAdminFeatures &&
                                      isPlatformAdminFeatureKey(f.key) &&
                                      appOn
                                    return (
                                      <TableCell key={role} className="p-1">
                                        <div className="flex justify-center">
                                          <Switch
                                            size="sm"
                                            checked={readOnlyFeature ? true : checked}
                                            disabled={readOnlyFeature}
                                            onCheckedChange={(on) =>
                                              onFeatureAccessChange(
                                                f.key,
                                                role,
                                                on ? 'enabled' : 'inherit',
                                              )
                                            }
                                            aria-label={
                                              readOnlyFeature
                                                ? `${f.label} for ${roleLabel(role)} — always on for platform tools`
                                                : `${f.label} for ${roleLabel(role)}`
                                            }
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
                    ) : (
                      <p className="text-muted-foreground text-sm">
                        Turn on the app for at least one role to configure features.
                      </p>
                    )
                  ) : null}
                </CardContent>
              </Card>
            </AccordionContent>
          </AccordionItem>
        )
      })}
    </Accordion>
  )
}
