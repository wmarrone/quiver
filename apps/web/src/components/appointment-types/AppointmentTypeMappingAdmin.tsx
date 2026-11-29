import {
  useCdrAppointmentTypeMappingsQuery,
  usePatchCdrAppointmentTypeMappingMutation,
} from '@/hooks/useCdrAppointmentTypeMappings'
import {
  RptPatientCohortRefreshCard,
  usePatientCohortFullRefresh,
} from '@/components/reporting/RptPatientCohortRefreshCard'
import type { PayerChannelKey, QuiverAppointmentTypeKey } from '@quiver/types'
import { PAYER_CHANNELS, QUIVER_APPOINTMENT_TYPES } from '@quiver/types'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { ReportingHoursSetupWizard } from '@/components/reporting/ReportingHoursSetupWizard'
import { MappingImpactPanel } from '@/components/cdr/MappingImpactPanel'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useSessionQuery } from '@/hooks/useSession'
import { canAccessFeature } from '@/lib/featureAccess'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

const UNMAPPED = '__unmapped__'
const BULK_PLACEHOLDER = '__bulk__'

function quiverTypeLabel(key: QuiverAppointmentTypeKey | null): string {
  if (key == null) {
    return 'Unmapped'
  }
  return QUIVER_APPOINTMENT_TYPES.find((t) => t.key === key)?.name ?? key
}

function payerChannelLabel(key: PayerChannelKey | null): string {
  if (key == null) {
    return 'Unmapped'
  }
  return PAYER_CHANNELS.find((c) => c.key === key)?.name ?? key
}

export function AppointmentTypeMappingAdmin() {
  const listQuery = useCdrAppointmentTypeMappingsQuery()
  const patchMutation = usePatchCdrAppointmentTypeMappingMutation()
  const session = useSessionQuery()
  const featureAccess = useFeatureAccessQuery()
  const canSuggest = canAccessFeature(featureAccess.data, 'org-admin.locations.manage')
  const [suggestOpen, setSuggestOpen] = useState(false)
  const unrestricted =
    session.data?.principal.nonclinicalScopeKind == null ||
    session.data.principal.nonclinicalScopeKind === 'unrestricted'
  const [cohortsDirty, setCohortsDirty] = useState(false)
  const {
    refreshFromEarliestData,
    isPending: refreshPending,
    rebuildRange,
  } = usePatientCohortFullRefresh({
    onRefreshSucceeded: () => setCohortsDirty(false),
  })
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [bulkBusy, setBulkBusy] = useState(false)

  useEffect(() => {
    if (!cohortsDirty) return
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [cohortsDirty])

  const types = listQuery.data?.types ?? []
  const allSlugs = useMemo(() => types.map((t) => t.slug), [types])
  const allSelected = allSlugs.length > 0 && selected.size === allSlugs.length
  const someSelected = selected.size > 0 && !allSelected
  const busy = patchMutation.isPending || bulkBusy

  function toggleOne(slug: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (checked) next.add(slug)
      else next.delete(slug)
      return next
    })
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(allSlugs) : new Set())
  }

  async function applyBulk(patch: {
    quiverAppointmentTypeKey?: QuiverAppointmentTypeKey | null
    payerChannel?: PayerChannelKey | null
  }) {
    const slugs = [...selected]
    if (slugs.length === 0) return
    setBulkBusy(true)
    try {
      const results = await Promise.allSettled(
        slugs.map((slug) => patchMutation.mutateAsync({ slug, ...patch })),
      )
      const failed = results.filter((r) => r.status === 'rejected').length
      const ok = results.length - failed
      if (ok > 0 && patch.quiverAppointmentTypeKey !== undefined) {
        setCohortsDirty(true)
      }
      if (failed === 0) {
        toast.success(`Updated ${ok} appointment type${ok === 1 ? '' : 's'}`)
        setSelected(new Set())
      } else {
        toast.error(`Updated ${ok}, failed ${failed}`)
      }
    } finally {
      setBulkBusy(false)
    }
  }

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (listQuery.isError || listQuery.data == null) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load appointment types.
      </p>
    )
  }

  const { mappedCount, totalCount } = listQuery.data

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Appointment type mapping</CardTitle>
          <CardDescription>
            Map clinic EHR appointment types to standardized Quiver categories and optional TPA vs
            private-pay channels. Used for VCP patient cohort calculations and opportunity splits.
            Select multiple rows to map them together.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {cohortsDirty ? (
            <p className="text-sm" role="status">
              Appointment type maps changed. VCP cohort metrics are stale until you refresh.
            </p>
          ) : null}
          <MappingImpactPanel kind="appointment_type" />
          <div className="flex flex-wrap items-center gap-2">
            {canSuggest ? (
              <Button type="button" variant="outline" onClick={() => setSuggestOpen(true)}>
                Suggest from appointments
              </Button>
            ) : null}
            <Button
              type="button"
              disabled={!unrestricted || refreshPending || types.length === 0}
              onClick={() => void refreshFromEarliestData()}
            >
              {refreshPending ? (
                <>
                  <Spinner className="mr-2 size-4" />
                  Refreshing cohorts…
                </>
              ) : (
                'Refresh cohorts'
              )}
            </Button>
            {!unrestricted ? (
              <span className="text-muted-foreground text-xs">
                Refreshing cohorts needs practice-wide access.
              </span>
            ) : null}
            <Badge variant="secondary">
              {mappedCount} of {totalCount} mapped
            </Badge>
            {selected.size > 0 ? (
              <>
                <Badge variant="outline">{selected.size} selected</Badge>
                <Select
                  value={BULK_PLACEHOLDER}
                  disabled={busy}
                  onValueChange={(value) => {
                    if (value === BULK_PLACEHOLDER) return
                    const quiverAppointmentTypeKey =
                      value === UNMAPPED ? null : (value as QuiverAppointmentTypeKey)
                    void applyBulk({ quiverAppointmentTypeKey })
                  }}
                >
                  <SelectTrigger className="w-[220px]" aria-label="Apply Quiver type to selected">
                    <SelectValue placeholder="Apply Quiver type…" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={BULK_PLACEHOLDER} disabled>
                      Apply Quiver type…
                    </SelectItem>
                    <SelectItem value={UNMAPPED}>Unmapped</SelectItem>
                    {QUIVER_APPOINTMENT_TYPES.map((option) => (
                      <SelectItem key={option.key} value={option.key}>
                        {option.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={BULK_PLACEHOLDER}
                  disabled={busy}
                  onValueChange={(value) => {
                    if (value === BULK_PLACEHOLDER) return
                    const payerChannel = value === UNMAPPED ? null : (value as PayerChannelKey)
                    void applyBulk({ payerChannel })
                  }}
                >
                  <SelectTrigger className="w-[200px]" aria-label="Apply payer channel to selected">
                    <SelectValue placeholder="Apply payer channel…" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={BULK_PLACEHOLDER} disabled>
                      Apply payer channel…
                    </SelectItem>
                    <SelectItem value={UNMAPPED}>Unmapped</SelectItem>
                    {PAYER_CHANNELS.map((option) => (
                      <SelectItem key={option.key} value={option.key}>
                        {option.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => setSelected(new Set())}
                >
                  Clear selection
                </Button>
              </>
            ) : null}
          </div>
          {types.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No appointment types harvested yet. Run an EHR sync to import clinic appointment
              types.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                      onCheckedChange={(value) => toggleAll(value === true)}
                      aria-label="Select all appointment types"
                      disabled={busy}
                    />
                  </TableHead>
                  <TableHead>Clinic type</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Quiver type</TableHead>
                  <TableHead>Payer channel</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {types.map((type) => (
                  <TableRow
                    key={type.slug}
                    data-state={selected.has(type.slug) ? 'selected' : undefined}
                  >
                    <TableCell>
                      <Checkbox
                        checked={selected.has(type.slug)}
                        onCheckedChange={(value) => toggleOne(type.slug, value === true)}
                        aria-label={`Select ${type.name}`}
                        disabled={busy}
                      />
                    </TableCell>
                    <TableCell className="font-medium">{type.name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {type.defaultDurationSeconds != null
                        ? `${Math.round(type.defaultDurationSeconds / 60)} min`
                        : '—'}
                    </TableCell>
                    <TableCell>
                      <Select
                        value={type.quiverAppointmentTypeKey ?? UNMAPPED}
                        disabled={busy}
                        onValueChange={(value) => {
                          const quiverAppointmentTypeKey =
                            value === UNMAPPED ? null : (value as QuiverAppointmentTypeKey)
                          patchMutation.mutate(
                            { slug: type.slug, quiverAppointmentTypeKey },
                            {
                              onSuccess: () => {
                                toast.success(`Mapped ${type.name}`)
                                setCohortsDirty(true)
                              },
                              onError: () => toast.error(`Failed to map ${type.name}`),
                            },
                          )
                        }}
                      >
                        <SelectTrigger
                          className="w-[180px]"
                          aria-label={`Quiver type for ${type.name}`}
                        >
                          <SelectValue>
                            {quiverTypeLabel(type.quiverAppointmentTypeKey)}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={UNMAPPED}>Unmapped</SelectItem>
                          {QUIVER_APPOINTMENT_TYPES.map((option) => (
                            <SelectItem key={option.key} value={option.key}>
                              {option.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      <Select
                        value={type.payerChannel ?? UNMAPPED}
                        disabled={busy}
                        onValueChange={(value) => {
                          const payerChannel =
                            value === UNMAPPED ? null : (value as PayerChannelKey)
                          patchMutation.mutate(
                            { slug: type.slug, payerChannel },
                            {
                              onSuccess: () => {
                                toast.success(`Updated payer channel for ${type.name}`)
                              },
                              onError: () =>
                                toast.error(`Failed to update payer channel for ${type.name}`),
                            },
                          )
                        }}
                      >
                        <SelectTrigger
                          className="w-[160px]"
                          aria-label={`Payer channel for ${type.name}`}
                        >
                          <SelectValue>{payerChannelLabel(type.payerChannel)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={UNMAPPED}>Unmapped</SelectItem>
                          {PAYER_CHANNELS.map((option) => (
                            <SelectItem key={option.key} value={option.key}>
                              {option.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <RptPatientCohortRefreshCard
        onRefreshSucceeded={(range) => {
          if (range === 'earliest') {
            setCohortsDirty(false)
            return
          }
          if (
            rebuildRange != null &&
            range.from <= (rebuildRange.earliestDataMonth ?? rebuildRange.from) &&
            range.to >= rebuildRange.to
          ) {
            setCohortsDirty(false)
          }
        }}
      />
      {suggestOpen ? (
        <ReportingHoursSetupWizard open initialStep={2} onOpenChange={setSuggestOpen} />
      ) : null}
    </div>
  )
}
