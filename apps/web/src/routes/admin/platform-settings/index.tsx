import { useApiClient } from '@/providers/ApiClientProvider'
import { FieldInput } from '@/components/forms/fieldControls'
import { RingsBreakpointsFields } from '@/components/bullseye/RingsBreakpointsFields'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { bullseyeQueryKeys } from '@/lib/bullseye/queryKeys'
import {
  PLATFORM_SETTING_BY_KEY,
  PLATFORM_SETTING_DEFINITIONS,
  bullseyeDefaultChartSchema,
  platformSettingCatalogDefault,
  putPlatformSettingsRequestSchema,
  type BullseyeDefaultChart,
  type PlatformSettingKey,
  type PlatformSettingsMetaPayload,
  type PutPlatformSettingsRequest,
} from '@quiver/types'
import { zodResolver } from '@hookform/resolvers/zod'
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Controller, useForm, type FieldPath, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import type { z } from 'zod'

type FormInput = z.input<typeof putPlatformSettingsRequestSchema>
type FormOutput = z.output<typeof putPlatformSettingsRequestSchema>

const QUERY_KEY = ['platformSettings'] as const

const SETTING_GROUP_CARDS: Record<string, { title: string; description: string }> = {
  suno: {
    title: 'Suno integration',
    description:
      'Partner API client, scheduled harvest caps and the 5-minute visit-window refresh. An in-flight harvest finishes on the values it started with. Turning off Visit-window refresh pauses only the 5-minute refresh and the visit-day intake pull; the 30-minute scheduled harvest keeps running.',
  },
  workQueue: {
    title: 'Background work',
    description:
      'Heavy jobs on the background work queue. This cap does not change scheduled harvest concurrency.',
  },
  noahEs: {
    title: 'NOAH ES events',
    description:
      'Change-notice drain, catch-up batch, and subscription check. Zero waiting notices is not a health signal.',
  },
  bullseye: {
    title: 'Bullseye chart',
    description:
      'Platform-wide default ring count and dB breakpoints. Simulator session edits and operator per-compute overrides are not saved here.',
  },
  platform: {
    title: 'Assistant',
    description:
      'Quiver Assistant connection, operator-account access, and write limits. Switches stay off until an operator turns them on. Tax IDs and practice and location contact details are sent to the assistant host as sensitive business data (no PHI).',
  },
}

function settingGroups(): Array<{
  group: string
  defs: (typeof PLATFORM_SETTING_DEFINITIONS)[number][]
}> {
  const groups: Array<{
    group: string
    defs: (typeof PLATFORM_SETTING_DEFINITIONS)[number][]
  }> = []
  const indexByGroup = new Map<string, number>()
  for (const def of PLATFORM_SETTING_DEFINITIONS) {
    const existing = indexByGroup.get(def.group)
    if (existing == null) {
      indexByGroup.set(def.group, groups.length)
      groups.push({ group: def.group, defs: [def] })
    } else {
      groups[existing]!.defs.push(def)
    }
  }
  return groups
}

function catalogDefaultChart(): { rings: number; breakpoints: number[] } {
  const def = PLATFORM_SETTING_BY_KEY.get('bullseye.defaultChart')
  if (def == null || def.valueKind !== 'json') {
    throw new Error('bullseye.defaultChart catalog entry is missing')
  }
  return { rings: def.defaultValue.rings, breakpoints: [...def.defaultValue.breakpoints] }
}

function chartSeed(data: PlatformSettingsMetaPayload | undefined): BullseyeDefaultChart {
  const chart = data?.bullseye.defaultChart
  if (chart != null && bullseyeDefaultChartSchema.safeParse(chart).success) return chart
  return catalogDefaultChart()
}

function toFormValues(data: PlatformSettingsMetaPayload): FormInput {
  return {
    suno: {
      apiBaseUrl: data.suno.apiBaseUrl,
      appBaseUrl: data.suno.appBaseUrl,
      pageDelayMs: data.suno.pageDelayMs,
      maxRetries: data.suno.maxRetries,
      rateLimitMaxRetries: data.suno.rateLimitMaxRetries,
      autoSyncIntervalMinutes: data.suno.autoSyncIntervalMinutes,
      scheduledHarvestMaxConcurrent: data.suno.scheduledHarvestMaxConcurrent,
      scheduledHarvestMaxConcurrentHeavy: data.suno.scheduledHarvestMaxConcurrentHeavy,
      fileFeedMissingTypeGraceHours: data.suno.fileFeedMissingTypeGraceHours,
      visitWindowRefreshEnabled: data.suno.visitWindowRefreshEnabled !== false,
    },
    workQueue: {
      maxConcurrentHeavy: data.workQueue.maxConcurrentHeavy,
    },
    noahEs: { ...data.noahEs },
    bullseye: {
      defaultChart: {
        rings: data.bullseye.defaultChart.rings,
        breakpoints: [...data.bullseye.defaultChart.breakpoints],
      },
    },
    platform: {
      assistantMcp: data.platform.assistantMcp === true,
      assistantMcpOperator: data.platform.assistantMcpOperator === true,
      assistantMcpWrite: data.platform.assistantMcpWrite === true,
      assistantMcpWritePerMinute: Number(data.platform.assistantMcpWritePerMinute),
      assistantMcpWritePerDay: Number(data.platform.assistantMcpWritePerDay),
      assistantMcpDeactivatePerHour: Number(data.platform.assistantMcpDeactivatePerHour),
      assistantMcpUserPerMinute: Number(data.platform.assistantMcpUserPerMinute),
      assistantMcpIpPerMinute: Number(data.platform.assistantMcpIpPerMinute),
      documentsReaperEnabled: data.platform.documentsReaperEnabled !== false,
      careVisitWorkspace: data.platform.careVisitWorkspace === true,
      patientIntakeViewEnabled: data.platform.patientIntakeViewEnabled === true,
    },
  }
}

function sourceForField(
  sources: PlatformSettingsMetaPayload['sources'],
  key: PlatformSettingKey,
): PlatformSettingsMetaPayload['sources'][PlatformSettingKey] {
  return sources[key] ?? 'default'
}

export default function AdminPlatformSettingsRoute() {
  const client = useApiClient()
  const qc = useQueryClient()
  const [resetOpen, setResetOpen] = useState(false)
  const [chartValid, setChartValid] = useState(true)

  const settingsQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => client.internalPlatformSettings.get(),
  })

  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(putPlatformSettingsRequestSchema) as Resolver<
      FormInput,
      unknown,
      FormOutput
    >,
    defaultValues: {
      suno: {
        apiBaseUrl: String(platformSettingCatalogDefault('suno.apiBaseUrl')),
        appBaseUrl: String(platformSettingCatalogDefault('suno.appBaseUrl')),
        pageDelayMs: Number(platformSettingCatalogDefault('suno.pageDelayMs')),
        maxRetries: Number(platformSettingCatalogDefault('suno.maxRetries')),
        rateLimitMaxRetries: Number(platformSettingCatalogDefault('suno.rateLimitMaxRetries')),
        autoSyncIntervalMinutes: Number(
          platformSettingCatalogDefault('suno.autoSyncIntervalMinutes'),
        ),
        scheduledHarvestMaxConcurrent: Number(
          platformSettingCatalogDefault('suno.scheduledHarvestMaxConcurrent'),
        ),
        scheduledHarvestMaxConcurrentHeavy: Number(
          platformSettingCatalogDefault('suno.scheduledHarvestMaxConcurrentHeavy'),
        ),
        fileFeedMissingTypeGraceHours: Number(
          platformSettingCatalogDefault('suno.fileFeedMissingTypeGraceHours'),
        ),
        visitWindowRefreshEnabled:
          platformSettingCatalogDefault('suno.visitWindowRefreshEnabled') === true,
      },
      workQueue: {
        maxConcurrentHeavy: Number(platformSettingCatalogDefault('workQueue.maxConcurrentHeavy')),
      },
      noahEs: {
        maxConcurrentEventDrains: Number(
          platformSettingCatalogDefault('noahEs.maxConcurrentEventDrains'),
        ),
        eventCatchUpOrgBatch: Number(platformSettingCatalogDefault('noahEs.eventCatchUpOrgBatch')),
        maxConcurrentCollapses: Number(
          platformSettingCatalogDefault('noahEs.maxConcurrentCollapses'),
        ),
        eventBurstCollapseThreshold: Number(
          platformSettingCatalogDefault('noahEs.eventBurstCollapseThreshold'),
        ),
        eventDrainClaimBatch: Number(platformSettingCatalogDefault('noahEs.eventDrainClaimBatch')),
        webhookMaxPerConnectionHour: Number(
          platformSettingCatalogDefault('noahEs.webhookMaxPerConnectionHour'),
        ),
        eventBacklogAlarmSeconds: Number(
          platformSettingCatalogDefault('noahEs.eventBacklogAlarmSeconds'),
        ),
        subscriptionCheckIntervalMinutes: Number(
          platformSettingCatalogDefault('noahEs.subscriptionCheckIntervalMinutes'),
        ),
      },
      bullseye: { defaultChart: catalogDefaultChart() },
      platform: {
        assistantMcp: false,
        assistantMcpOperator: false,
        assistantMcpWrite: false,
        assistantMcpWritePerMinute: 300,
        assistantMcpWritePerDay: 0,
        assistantMcpDeactivatePerHour: 60,
        assistantMcpUserPerMinute: 300,
        assistantMcpIpPerMinute: 300,
        documentsReaperEnabled: true,
        careVisitWorkspace: false,
        patientIntakeViewEnabled: false,
      },
    },
  })

  useEffect(() => {
    if (settingsQuery.data != null) {
      form.reset(toFormValues(settingsQuery.data))
    }
  }, [settingsQuery.data, form])

  const saveMutation = useMutation({
    mutationFn: async (body: PutPlatformSettingsRequest) => {
      await client.internalPlatformSettings.put(body)
    },
    onSuccess: async () => {
      toast.success('Platform settings saved.')
      await qc.invalidateQueries({ queryKey: QUERY_KEY })
      await qc.invalidateQueries({ queryKey: bullseyeQueryKeys.defaults })
    },
    onError: () => toast.error('Could not save platform settings.'),
  })

  const clearMutation = useMutation({
    mutationFn: async () => {
      await client.internalPlatformSettings.clear()
    },
    onSuccess: async () => {
      toast.success('Platform settings reset to defaults.')
      setResetOpen(false)
      await qc.invalidateQueries({ queryKey: QUERY_KEY })
      await qc.invalidateQueries({ queryKey: bullseyeQueryKeys.defaults })
    },
    onError: () => toast.error('Could not reset platform settings.'),
  })

  if (settingsQuery.isError) {
    return (
      <div className="flex w-full flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Platform settings</h1>
        <p className="text-destructive text-sm">Could not load platform settings.</p>
      </div>
    )
  }

  const sources = settingsQuery.data?.sources

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Platform settings</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Global operational tunables and kill switches. Changes apply to running API tasks within
          about 60 seconds. Keys marked DB only ignore environment variables so changes remain
          audited here; other keys allow break-glass environment overrides.
        </p>
      </div>

      {settingsQuery.isLoading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : (
        <form
          className="flex flex-col gap-6"
          onSubmit={form.handleSubmit(
            (values) => saveMutation.mutate(values),
            createNotifyFormErrors(form),
          )}
        >
          {settingGroups().map(({ group, defs }) => {
            const copy = SETTING_GROUP_CARDS[group]
            return (
              <Card key={group}>
                <CardHeader>
                  <CardTitle asChild>
                    <h2>{copy?.title ?? group}</h2>
                  </CardTitle>
                  {copy?.description != null ? (
                    <CardDescription>{copy.description}</CardDescription>
                  ) : null}
                </CardHeader>
                <CardContent>
                  <FieldGroup className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
                    {defs.map((def) => {
                      const key = def.key as PlatformSettingKey
                      const source = sources != null ? sourceForField(sources, key) : 'default'
                      const envOverridden = source === 'env'
                      const catalog = PLATFORM_SETTING_BY_KEY.get(key)!
                      const fieldName = `${def.group}.${def.field}` as FieldPath<FormInput>
                      const wide = catalog.field === 'apiBaseUrl' || catalog.valueKind === 'json'
                      const rejected = settingsQuery.data?.rejectedSources?.[key] ?? []

                      return (
                        <Controller
                          key={key}
                          control={form.control}
                          name={fieldName}
                          render={({ field, fieldState }) => (
                            <Field
                              data-invalid={fieldState.invalid}
                              className={wide ? 'md:col-span-2 xl:col-span-3' : undefined}
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <FieldLabel htmlFor={fieldName}>{catalog.label}</FieldLabel>
                                {envOverridden ? (
                                  <Badge variant="secondary">Overridden by environment</Badge>
                                ) : source === 'database' ? (
                                  <Badge variant="outline">Database</Badge>
                                ) : (
                                  <Badge variant="outline">Default</Badge>
                                )}
                                {catalog.envVar == null ? (
                                  <Badge variant="secondary">DB only</Badge>
                                ) : null}
                              </div>
                              <FieldDescription>{catalog.helpText}</FieldDescription>
                              {envOverridden && catalog.envVar != null ? (
                                <p className="text-xs text-amber-700 dark:text-amber-400">
                                  {catalog.envVar} is set on this API task, so a saved value will
                                  not take effect until the env var is cleared.
                                </p>
                              ) : null}
                              {rejected.includes('database') ? (
                                <p className="text-xs text-amber-700 dark:text-amber-400">
                                  Stored value invalid. Using default/environment
                                </p>
                              ) : null}
                              {rejected.includes('env') ? (
                                <p className="text-xs text-amber-700 dark:text-amber-400">
                                  Environment value invalid. Using stored value/default
                                </p>
                              ) : null}
                              {rejected.includes('database') ? (
                                <p className="text-xs text-amber-700 dark:text-amber-400">
                                  Saving this form replaces the stored value.
                                </p>
                              ) : null}
                              {catalog.valueKind === 'json' ? (
                                <RingsBreakpointsFields
                                  mode="settings"
                                  idPrefix={fieldName}
                                  rings={(field.value as BullseyeDefaultChart).rings}
                                  breakpoints={(field.value as BullseyeDefaultChart).breakpoints}
                                  seed={chartSeed(settingsQuery.data)}
                                  disabled={saveMutation.isPending}
                                  onValidityChange={setChartValid}
                                  onChange={(next) => field.onChange(next)}
                                />
                              ) : catalog.valueKind === 'boolean' ? (
                                <input
                                  id={fieldName}
                                  type="checkbox"
                                  checked={field.value === true}
                                  disabled={saveMutation.isPending}
                                  onChange={(e) => field.onChange(e.target.checked)}
                                  onBlur={field.onBlur}
                                  name={field.name}
                                  ref={field.ref}
                                />
                              ) : (
                                <FieldInput
                                  id={fieldName}
                                  type={catalog.valueKind === 'number' ? 'number' : 'text'}
                                  value={field.value == null ? '' : String(field.value)}
                                  disabled={saveMutation.isPending}
                                  onChange={(e) => {
                                    if (catalog.valueKind === 'number') {
                                      const n = e.target.value === '' ? 0 : Number(e.target.value)
                                      field.onChange(Number.isFinite(n) ? n : 0)
                                    } else {
                                      field.onChange(e.target.value)
                                    }
                                  }}
                                  onBlur={field.onBlur}
                                  name={field.name}
                                  ref={field.ref}
                                />
                              )}
                              <FieldError
                                errors={fieldState.error ? [fieldState.error] : undefined}
                              />
                            </Field>
                          )}
                        />
                      )
                    })}
                  </FieldGroup>
                </CardContent>
              </Card>
            )
          })}

          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              disabled={saveMutation.isPending || settingsQuery.isLoading || !chartValid}
            >
              {saveMutation.isPending ? 'Saving…' : 'Save settings'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={clearMutation.isPending}
              onClick={() => setResetOpen(true)}
            >
              Reset to defaults
            </Button>
          </div>
        </form>
      )}

      <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset platform settings?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes all database overrides and reverts every catalog key to its env override
              (if set) or catalog default, including turning Visit-window refresh back on. Arrow
              Care visit workspace keeps its stored setting and can only be changed with its own
              toggle. This cannot be undone from the UI.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearMutation.isPending}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={clearMutation.isPending}
              onClick={() => clearMutation.mutate()}
            >
              {clearMutation.isPending ? 'Resetting…' : 'Reset to defaults'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
